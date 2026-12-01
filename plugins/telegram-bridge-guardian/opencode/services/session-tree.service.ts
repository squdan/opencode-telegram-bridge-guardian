/*
 * Árbol de sesiones, ejecuciones, finalización única y hook experimental.idle.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { randomBytes } from "node:crypto";
import { CONFIG } from "../../shared/config";
import { humanAgentLabel } from "../labels";
import { accumulatedSessionText } from "../state";
import { asObject, firstString } from "../../shared/text";
import { createSessionInfoService, unwrapSessionData } from "./session-info.service";
import { createSessionPruner } from "./session-prune.service";
import { createExperimentalIdleHandler } from "./experimental-idle.service";
import { createRunStatusService } from "./run-status.service";
import { mapWithConcurrency } from "../../shared/async";
import { createRunReportService } from "./run-report.service";
import { runWithLogContext } from "../../shared/logger";
import { extractRequestID } from "../payload";
import { sleep, withTimeout } from "../../shared/time";
import type { RunState, SessionOutcome, SessionState } from "../types";
import type { PluginServices } from "../../kernel/plugin-services";
import { toItems } from "../adapters/pagination";
import { t } from "../../shared/i18n/index";

const FINAL_RESULT_TTL_MS = 24 * 60 * 60 * 1000;
const FINAL_RESULT_MAX_ENTRIES = 5;
const LOCAL_PERMISSION_GRACE_MS = 2000;

/**
 * Una tarjeta local solo puede retirarse por reconciliación si ya se entregó.
 * Las que aún esperan agrupación, análisis o reintento deben conservarse.
 */
export function shouldKeepLocalPermission(
  pending: { sent: boolean; createdAt: number },
  now = Date.now(),
): boolean {
  return !pending.sent || now - pending.createdAt < LOCAL_PERMISSION_GRACE_MS;
}

export function createSessionTree(services: PluginServices) {
  const PERMISSION_LIST_CACHE_MS = 2500;
  const CHILD_LIST_CACHE_MS = 2000;
  const permissionListCache = new Map<string, { at: number; entries: any[] }>();
  const childListCache = new Map<string, { at: number; children: any[] }>();
  const sessionInfo = createSessionInfoService({
    projectName: services.projectName,
    confirmedRootSessionIDs: services.confirmedRootSessionIDs,
    branchForDirectory: (directory) => services.branchForDirectory(directory),
  });
  const pruner = createSessionPruner(services, permissionListCache);
  const runReport = createRunReportService(services, collectTreeSessionIDs);
  const handleExperimentalIdle = createExperimentalIdleHandler(services, {
    clearParentBackgroundReference,
    noteTreeActivity,
    scheduleTreeReevaluation,
  });
  const runStatus = createRunStatusService({
    getState: (sessionID) => services.sessionStatesByID.get(sessionID),
    getRun: (sessionID) => services.runsByRootSessionID.get(sessionID),
    collectTreeSessionIDs,
    pendingPermissions: () => services.pendingPermissionCardsByToken.values(),
    hasPendingForm: (sessionID) => services.pendingFormTitleBySessionID.has(sessionID),
    decisionCounts: (sessionID) => services.decisionAudit?.counts?.(sessionID),
  });

  async function refreshSessionInfo(
    sessionID: string,
    force = false,
    metadata = false,
  ): Promise<SessionState | undefined> {
    if (!sessionID) return undefined;
    const state = services.getOrCreateSessionState(sessionID);
    const now = Date.now();
    if (!force && state.infoFetchedAt && now - state.infoFetchedAt < 5000) return state;
    if (state.infoFetching) return state;
    if (typeof services.ctx?.session?.get !== "function") return state;
    state.infoFetching = true;
    try {
      const raw = await withTimeout(services.ctx.session.get({ sessionID }), 5000, "session.get");
      sessionInfo.applyInfo(state, raw, { metadata, authoritativeParent: true });
      state.infoFetchedAt = Date.now();
    } catch (error) {
      services.logger.warn(`[telegram-notify] No se pudo consultar la sesión ${sessionID}:`, error);
    } finally {
      state.infoFetching = false;
    }
    return state;
  }

  async function listChildSessions(parentID: string): Promise<any[]> {
    if (!parentID || typeof services.ctx?.session?.list !== "function") return [];
    const cached = childListCache.get(parentID);
    if (cached && Date.now() - cached.at < CHILD_LIST_CACHE_MS) {
      return cached.children;
    }
    try {
      const raw: any = await withTimeout(
        services.ctx.session.list({ parentID, limit: 100, archived: false }),
        5000,
        "session.list",
      );
      const page = asObject(raw);
      const entries = Array.isArray(raw)
        ? raw
        : Array.isArray(page.data)
          ? page.data
          : Array.isArray(page.items)
            ? page.items
            : Array.isArray(page.data?.items)
              ? page.data.items
              : [];
      const children: any[] = [];
      for (const entry of entries) {
        const child = unwrapSessionData(entry);
        const childID = firstString(child.id, child.sessionID);
        if (!childID || childID === parentID) continue;
        const declaredParent = firstString(child.parentID, child.session?.parentID);
        if (declaredParent && declaredParent !== parentID) continue;
        const childState = services.getOrCreateSessionState(childID);
        sessionInfo.applyInfo(childState, child, { metadata: true, authoritativeParent: true });
        if (childState.forkOf) {
          // Un fork no pertenece al árbol de subagentes de esta ejecución.
          continue;
        }
        if (!childState.parentID) childState.parentID = parentID;
        services.confirmedRootSessionIDs.delete(childID);
        childState.infoFetchedAt = Date.now();
        children.push(child);
      }
      childListCache.set(parentID, { at: Date.now(), children });
      if (childListCache.size > 500) childListCache.clear();
      return children;
    } catch (error) {
      services.logger.warn(`[telegram-notify] No se pudieron listar los hijos de ${parentID}:`, error);
      return [];
    }
  }

  async function loadSessionTree(
    rootID: string,
    discoverChildren = true,
    forceRefresh = false,
  ): Promise<Set<string>> {
    const seen = new Set<string>();
    const queued = new Set<string>([rootID]);
    let frontier: string[] = [rootID];
    const MAX_TREE_SESSIONS = 100;
    const CONCURRENCY = 4;

    while (frontier.length > 0 && seen.size < MAX_TREE_SESSIONS) {
      const level = frontier.slice(0, Math.max(0, MAX_TREE_SESSIONS - seen.size));
      frontier = [];
      for (const id of level) seen.add(id);

      const childrenByID = discoverChildren
        ? await mapWithConcurrency(level, CONCURRENCY, async (id) => {
            await refreshSessionInfo(id, forceRefresh, false);
            return listChildSessions(id);
          })
        : level.map(() => [] as any[]);

      const enqueue = (childID: string) => {
        if (!childID || seen.has(childID) || queued.has(childID)) return;
        queued.add(childID);
        frontier.push(childID);
      };

      // Índice por nivel: evita recorrer todas las sesiones por cada padre.
      const childrenByParent = new Map<string, string[]>();
      for (const state of services.sessionStatesByID.values()) {
        if (!state.parentID) continue;
        const list = childrenByParent.get(state.parentID) || [];
        list.push(state.sessionID);
        childrenByParent.set(state.parentID, list);
      }

      for (let index = 0; index < level.length; index++) {
        const id = level[index]!;
        for (const child of childrenByID[index] || []) {
          enqueue(firstString(child.id, child.sessionID));
        }
        for (const childID of childrenByParent.get(id) || []) {
          enqueue(childID);
        }
      }
    }
    return seen;
  }

  function collectTreeSessionIDs(rootID: string): Set<string> {
    const seen = new Set<string>();
    const queue: string[] = [rootID];
    const childrenByParent = new Map<string, string[]>();
    for (const state of services.sessionStatesByID.values()) {
      if (!state.parentID) continue;
      const list = childrenByParent.get(state.parentID) || [];
      list.push(state.sessionID);
      childrenByParent.set(state.parentID, list);
    }
    while (queue.length && seen.size < 100) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const childID of childrenByParent.get(id) || []) {
        if (!seen.has(childID)) queue.push(childID);
      }
    }
    return seen;
  }

  function rootAncestorID(sessionID: string): string {
    let current = sessionID;
    const visited = new Set<string>();
    for (let depth = 0; depth < 32; depth++) {
      if (visited.has(current)) break;
      visited.add(current);
      const state = services.sessionStatesByID.get(current);
      const parentID = state?.parentID || "";
      if (!parentID) break;
      current = parentID;
    }
    return current;
  }

  function isSubagentSession(sessionID: string): boolean {
    const state = services.sessionStatesByID.get(sessionID);
    return Boolean(state?.parentID && !state.forkOf);
  }

  function canSessionEmitFinalNotice(sessionID: string): boolean {
    const state = services.sessionStatesByID.get(sessionID);
    if (!state || state.parentID || state.forkOf) return false;
    // Evita atribuir un cierre a una sesión desconocida que podría ser un
    // subagente cuyo parentID aún no se ha podido verificar.
    return (
      state.infoFetchedAt > 0 ||
      services.confirmedRootSessionIDs.has(sessionID) ||
      sessionID === services.activeSessionID
    );
  }

  function clearParentBackgroundReference(sessionID: string): void {
    const state = services.sessionStatesByID.get(sessionID);
    const parentID = state?.parentID || "";
    if (!parentID) return;
    const parent = services.sessionStatesByID.get(parentID);
    if (!parent) return;
    for (const [key, work] of parent.idleBackground) {
      if (work.childSessionID === sessionID) parent.idleBackground.delete(key);
    }
  }

  function scheduleTreeReevaluation(sessionID: string, delayMs = 0): void {
    let current = sessionID;
    const visited = new Set<string>();
    for (let depth = 0; depth < 32; depth++) {
      if (visited.has(current)) break;
      visited.add(current);
      const run = services.runsByRootSessionID.get(current);
      if (run && !run.finalized) {
        scheduleRunEvaluation(current, run.generation, delayMs);
      }
      const parentID = services.sessionStatesByID.get(current)?.parentID || "";
      if (!parentID) break;
      current = parentID;
    }
  }

  async function findTopRootSessionID(sessionID: string): Promise<string> {
    let current = sessionID;
    const visited = new Set<string>();
    for (let depth = 0; depth < 32; depth++) {
      if (visited.has(current)) break;
      visited.add(current);
      await refreshSessionInfo(current, true, false);
      const state = services.sessionStatesByID.get(current);
      const parentID = state?.parentID || "";
      if (!parentID) break;
      current = parentID;
    }
    return current;
  }

  async function findRunRootSessionID(sessionID: string): Promise<string> {
    let current = sessionID;
    const visited = new Set<string>();
    for (let depth = 0; depth < 32; depth++) {
      if (visited.has(current)) break;
      visited.add(current);
      await refreshSessionInfo(current, false, false);
      const state = services.sessionStatesByID.get(current);
      if (!state || state.forkOf) break;
      const parentID = state.parentID;
      if (!parentID) break;
      await refreshSessionInfo(parentID, false, false);
      const parent = services.sessionStatesByID.get(parentID);
      if (!parent) break;
      const parentRun = services.runsByRootSessionID.get(parentID);
      const parentActive =
        !parent.forkOf &&
        (parent.executing ||
          parent.status === "busy" ||
          parent.status === "retry" ||
          parent.infoBusy === true ||
          Boolean(parentRun && !parentRun.finalized));
      if (!parentActive) break;
      current = parentID;
    }
    return current;
  }

  async function loadAgentCatalog(
    directory = "",
  ): Promise<Array<{ id: string; name: string; mode: string; hidden: boolean }>> {
    const now = Date.now();
    if (services.agentCatalogCache && now - services.agentCatalogCache.fetchedAt < 60000)
      return services.agentCatalogCache.items;
    const listMethod = (services.ctx as any)?.agent?.list;
    if (typeof listMethod !== "function") return [];
    try {
      const input = directory ? { location: { directory } } : undefined;
      const raw: any = await withTimeout(
        listMethod.call(services.ctx.agent, input),
        5000,
        "agent.list",
      );
      const page = asObject(raw);
      const entries = Array.isArray(raw)
        ? raw
        : Array.isArray(page.data)
          ? page.data
          : Array.isArray(page.items)
            ? page.items
            : [];
      const items = entries
        .map((entry: any) => ({
          id: firstString(entry?.id, entry?.agentID),
          name: firstString(entry?.name, entry?.id),
          mode: firstString(entry?.mode),
          hidden: entry?.hidden === true,
        }))
        .filter((entry: any) => Boolean(entry.id));
      for (const item of items) {
        services.agentDisplayNameByAgentID.set(
          item.id.toLowerCase(),
          item.name || humanAgentLabel(item.id),
        );
      }
      services.agentCatalogCache = { fetchedAt: now, items };
      return items;
    } catch (error) {
      services.logger.warn("[telegram-notify] No se pudo consultar la lista de agentes:", error);
      return services.agentCatalogCache?.items || [];
    }
  }

  async function resolveModeAgent(
    raw: string,
    directory = "",
  ): Promise<{ id: string; name: string } | null> {
    const requested = raw.trim().toLowerCase();
    if (requested !== "plan" && requested !== "build") return null;
    const agents = await loadAgentCatalog(directory);
    const match = agents.find(
      (agent) => agent.id.toLowerCase() === requested || agent.name.toLowerCase() === requested,
    );
    if (agents.length > 0 && (!match || (match.id !== "plan" && match.id !== "build"))) return null;
    if (match) return { id: match.id, name: match.name || humanAgentLabel(match.id) };
    return { id: requested, name: humanAgentLabel(requested) };
  }

  function storeFinalResult(sessionID: string, title: string, text: string): string {
    const now = Date.now();
    for (const [token, result] of services.finalResultsByToken) {
      if (result.expiresAt <= now) services.finalResultsByToken.delete(token);
    }
    // Al llegar al límite se descarta el resultado más antiguo para dejar sitio
    // al nuevo; el botón del mensaje antiguo dejará de estar disponible.
    while (services.finalResultsByToken.size >= FINAL_RESULT_MAX_ENTRIES) {
      let oldestToken = "";
      let oldestCreatedAt = Number.POSITIVE_INFINITY;
      for (const [token, result] of services.finalResultsByToken) {
        if (result.createdAt < oldestCreatedAt) {
          oldestCreatedAt = result.createdAt;
          oldestToken = token;
        }
      }
      if (!oldestToken) break;
      services.finalResultsByToken.delete(oldestToken);
    }
    const token = randomBytes(8).toString("hex");
    const expiresAt = now + FINAL_RESULT_TTL_MS;
    services.finalResultsByToken.set(token, {
      sessionID,
      title,
      text,
      createdAt: now,
      expiresAt,
    });
    const timer = setTimeout(() => {
      const current = services.finalResultsByToken.get(token);
      if (current?.expiresAt === expiresAt) services.finalResultsByToken.delete(token);
    }, FINAL_RESULT_TTL_MS);
    (timer as any).unref?.();
    return token;
  }

  function ensureRunState(rootID: string): RunState {
    pruner.pruneFinalizedRuns();
    let run = services.runsByRootSessionID.get(rootID);
    if (!run || run.finalized) {
      run = {
        rootID,
        generation: (run?.generation || 0) + 1,
        logRequestID: "",
        startedAt: Date.now(),
        lastActivityAt: Date.now(),
        finalPending: false,
        finalized: false,
        terminalNotified: false,
        reportFlushed: false,
        reportStatus: null,
        completedAt: 0,
        timer: null,
        outcomes: new Map<string, SessionOutcome>(),
        finalModel: "",
        finalAgent: "",
        finalTitle: "",
        requestText: "",
        requestAgentName: "",
        pollCount: 0,
        waitAttempted: false,
      };
      services.runsByRootSessionID.set(rootID, run);
    }
    return run;
  }

  function noteTreeActivity(sessionID: string): void {
    const now = Date.now();
    const state = services.sessionStatesByID.get(sessionID);
    if (state) state.lastActivityAt = now;
    let current = sessionID;
    const visited = new Set<string>();
    for (let depth = 0; depth < 32; depth++) {
      if (visited.has(current)) break;
      visited.add(current);
      const run = services.runsByRootSessionID.get(current);
      if (run && !run.finalized) {
        run.lastActivityAt = now;
        // Si ya hay una evaluación programada, no se cancela/reprograma en cada
        // delta: al ejecutarse verá la actividad nueva y volverá a esperar.
        if (!run.timer) {
          scheduleRunEvaluation(
            current,
            run.generation,
            run.finalPending ? CONFIG.COMPLETION_POLL_MS : CONFIG.COMPLETION_WATCHDOG_MS,
          );
        }
      }
      const parentID = services.sessionStatesByID.get(current)?.parentID || "";
      if (!parentID) break;
      current = parentID;
    }
  }

  function scheduleRunEvaluation(rootID: string, generation: number, delayMs: number): void {
    if (services.isShuttingDown || services.abortController.signal.aborted) return;
    const run = services.runsByRootSessionID.get(rootID);
    if (!run || run.finalized || run.generation !== generation) return;
    if (run.timer) clearTimeout(run.timer);
    run.timer = setTimeout(
      () => {
        run.timer = null;
        void runWithLogContext({ sessionID: run.rootID, requestID: run.logRequestID }, () =>
          evaluateRunCompletion(rootID, generation).catch((error) => {
            services.logger.error(
              `[telegram-notify] Error evaluando el cierre del árbol ${run.rootID}:`,
              error,
            );
          }),
        );
      },
      Math.max(0, delayMs),
    );
  }

  function markRunReadyToFinalize(run: RunState, rootState: SessionState): void {
    run.finalPending = true;
    run.finalModel = rootState.modelName;
    run.finalAgent = rootState.agentName;
    run.finalTitle = rootState.title;
    run.outcomes.set(run.rootID, "succeeded");
  }

  function invalidatePermissionListCache(sessionID?: string): void {
    if (sessionID) permissionListCache.delete(sessionID);
    else permissionListCache.clear();
  }

  function invalidateChildListCache(sessionID?: string): void {
    if (sessionID) childListCache.delete(sessionID);
    else childListCache.clear();
  }

  async function listOpenPermissionRequests(sessionID: string): Promise<any[] | null> {
    if (typeof services.ctx?.permission?.list !== "function") return null;
    const cached = permissionListCache.get(sessionID);
    if (cached && Date.now() - cached.at < PERMISSION_LIST_CACHE_MS) return cached.entries;
    try {
      const result: any = await withTimeout(
        services.ctx.permission.list({ sessionID }),
        CONFIG.PERMISSION_TIMEOUT_MS,
        "permission.list",
      );
      const entries = toItems(result);
      permissionListCache.set(sessionID, { at: Date.now(), entries });
      return entries;
    } catch (error) {
      services.logger.error(`No se pudieron verificar permisos de ${sessionID}:`, error);
      return null;
    }
  }

  async function sessionHasOpenPermissionRequest(sessionID: string): Promise<boolean> {
    const local = [...services.pendingPermissionCardsByToken.values()].filter(
      (pending) => pending.sessionID === sessionID,
    );
    const entries = await listOpenPermissionRequests(sessionID);
    if (entries === null) return local.length > 0;
    if (entries.length === 0) {
      // OpenCode es la fuente de verdad, pero una tarjeta que aún no se ha
      // entregado no puede eliminarse: puede estar esperando la ventana de
      // agrupación, el análisis del LLM o un reintento de Telegram. Solo se
      // retiran tarjetas ya enviadas y fuera de la ventana inicial.
      const now = Date.now();
      const keep = local.filter((pending) => shouldKeepLocalPermission(pending, now));
      for (const pending of local) {
        if (!keep.includes(pending)) {
          services.logger.debug(
            `[telegram-notify] Permiso ${pending.token} retirado: permission.list vacío y tarjeta ya enviada.`,
          );
          services.permissionManager.removePendingPermission(pending.token);
        }
      }
      return keep.length > 0;
    }
    if (CONFIG.NOTIFY_ON_PERMISSIONS) {
      for (const entry of entries.slice(0, 10)) {
        const request = asObject(entry?.permission ?? entry?.request ?? entry);
        const requestID = extractRequestID(request) || extractRequestID(entry);
        if (requestID && !services.permissionCardTokenByRequest.has(`${sessionID}:${requestID}`)) {
          await services.permissionManager.announcePendingPermission(request, sessionID);
        }
      }
    }
    return true;
  }

  async function collectTreeBusyReasons(tree: Set<string>): Promise<string[]> {
    const reasons: string[] = [];
    let activeShells = 0;
    let queuedInputs = 0;
    let backgroundWork = 0;

    const treeIDs = [...tree];
    // Las consultas de permisos se paralelizan con límite y se cachean unos
    // segundos: antes se hacían en serie y se repetían en cada reevaluación.
    const permissionOpen = await mapWithConcurrency(treeIDs, 4, (id) =>
      sessionHasOpenPermissionRequest(id),
    );

    for (let index = 0; index < treeIDs.length; index++) {
      const id = treeIDs[index]!;
      const state = services.sessionStatesByID.get(id);
      if (!state) continue;
      if (state.executing || state.running) reasons.push(`ejecución activa en ${id}`);
      if (state.status === "busy" || state.status === "retry")
        reasons.push(`estado ${state.status} en ${id}`);
      if (state.infoBusy === true) reasons.push(`sesión ocupada según OpenCode en ${id}`);
      activeShells += state.activeShells.size;
      queuedInputs += state.pendingInbox.size;
      backgroundWork += state.idleBackground.size;
      if (permissionOpen[index] === true) {
        reasons.push(`permiso pendiente en ${id}`);
      }
      if (services.pendingFormTitleBySessionID.has(id)) {
        reasons.push(`formulario pendiente en ${id}`);
      }
    }

    if (activeShells > 0) reasons.push(`${activeShells} proceso(s) shell activo(s)`);
    if (queuedInputs > 0) reasons.push(`${queuedInputs} entrada(s) en cola`);
    if (backgroundWork > 0) reasons.push(`${backgroundWork} trabajo(s) en segundo plano`);
    if (services.unroutedFormTitlesByFormID.size > 0) {
      reasons.push("formulario sin sesión identificable");
    }
    // Deduplicar manteniendo el orden.
    return [...new Set(reasons)];
  }

  async function notifyRunTerminalFromSessionInfo(
    run: RunState,
    rootState: SessionState,
    tree?: Set<string>,
  ): Promise<void> {
    if (run.terminalNotified) return;
    run.terminalNotified = true;
    const report = await runReport.flush(run, rootState.lastOutcome || "failed", tree);
    let cardSent = false;
    if (rootState.lastOutcome === "failed" && CONFIG.NOTIFY_ON_ERROR) {
      const context = {
        project: rootState.projectLabel || services.projectName,
        branch: rootState.branchName || services.currentGitBranch,
        model: rootState.modelName || t("common.unknown"),
        agent: services.displayAgent(rootState.agentName || "") || t("common.unknown"),
      };
      const card = services.notifications.runTerminal({
        context,
        sessionID: run.rootID,
        kind: "error",
        durationMs: Math.max(0, Date.now() - (run.startedAt || Date.now())),
        report,
      });
      cardSent = (await services.channel.send(card)).ok;
    } else if (rootState.lastOutcome === "interrupted" && CONFIG.NOTIFY_ON_INTERRUPT) {
      const context = {
        project: rootState.projectLabel || services.projectName,
        branch: rootState.branchName || services.currentGitBranch,
        model: rootState.modelName || t("common.unknown"),
        agent: services.displayAgent(rootState.agentName || "") || t("common.unknown"),
      };
      const card = services.notifications.runTerminal({
        context,
        sessionID: run.rootID,
        kind: "interrupted",
        durationMs: Math.max(0, Date.now() - (run.startedAt || Date.now())),
        report,
      });
      cardSent = (await services.channel.send(card)).ok;
    }
    if (!cardSent) await runReport.sendNotice(report);
  }

  async function sendRunFinalNotification(run: RunState, tree: Set<string>): Promise<void> {
    if (services.isShuttingDown || services.abortController.signal.aborted) return;
    if (
      !services.runsByRootSessionID.has(run.rootID) ||
      services.runsByRootSessionID.get(run.rootID) !== run ||
      run.finalized
    )
      return;
    if (!services.isTelegramReady && !services.telegramBootstrapFailedPermanently) {
      // El árbol ya terminó, pero el bootstrap de Telegram sigue en curso.
      // No se pierde el cierre: se reintenta cuando el bot esté validado.
      scheduleRunEvaluation(run.rootID, run.generation, 3000);
      return;
    }
    const root = services.sessionStatesByID.get(run.rootID);
    if (!root) return;

    const children = [...tree].filter((id) => id !== run.rootID);
    const failed = children.filter(
      (id) => services.sessionStatesByID.get(id)?.lastOutcome === "failed",
    ).length;
    const interrupted = children.filter(
      (id) => services.sessionStatesByID.get(id)?.lastOutcome === "interrupted",
    ).length;
    const succeeded = children.filter(
      (id) => services.sessionStatesByID.get(id)?.lastOutcome === "succeeded",
    ).length;
    const unknown = Math.max(0, children.length - succeeded - failed - interrupted);
    const incidents = failed + interrupted;
    const context = {
      project: root.projectLabel || services.projectName,
      branch: root.branchName || services.currentGitBranch,
      model: run.finalModel || root.modelName || t("common.unknown"),
      agent:
        services.displayAgent(run.finalAgent || root.agentName || "") || t("common.unknown"),
    };
    const summary = (root.lastCompletedText || accumulatedSessionText(root)).trim();
    let resultToken = "";
    if (CONFIG.NOTIFY_ON_SUCCESS && summary) {
      resultToken = storeFinalResult(run.rootID, run.finalTitle || root.title, summary);
    }
    const statusEntry = [...services.startedRequestsByToken.entries()]
      .filter(([, request]) => request.sessionID === run.rootID)
      .sort((left, right) => right[1].startedAt - left[1].startedAt)[0];
    const statusToken = statusEntry?.[0] || "";

    // El informe se genera antes de la tarjeta para poder incluir su estado en
    // el propio mensaje de cierre. Es una herramienta de desarrollo
    // independiente de GUARDIAN_NOTIFY_ON_SUCCESS.
    const report = await runReport.flush(run, "succeeded", tree);

    let cardSent = false;
    if (CONFIG.NOTIFY_ON_SUCCESS) {
      const card = services.notifications.runClose({
        context,
        sessionID: run.rootID,
        title: run.finalTitle || root.title,
        durationMs: Math.max(0, (run.completedAt || Date.now()) - (run.startedAt || Date.now())),
        incidents: incidents > 0 || unknown > 0,
        unknownSubagents: unknown > 0,
        subagents: {
          total: children.length,
          succeeded,
          failed,
          interrupted,
          unknown,
        },
        usage: root.usageKnown
          ? {
              inputTokens: root.inputTokens,
              outputTokens: root.outputTokens,
              totalCost: root.totalCost,
            }
          : undefined,
        resultToken: resultToken || undefined,
        statusToken: statusToken || undefined,
        decisions: services.decisionAudit?.counts?.(run.rootID),
        report,
      });
      cardSent = (await services.channel.send(card)).ok;
      if (!cardSent) {
        if (resultToken) services.finalResultsByToken.delete(resultToken);
        services.logger.error(
          `[telegram-notify] No se pudo enviar el cierre único del árbol ${run.rootID}.`,
        );
      }
    }
    if (!cardSent) await runReport.sendNotice(report);

    // Conservar el turno antes de limpiar el texto. Se usa la petición y el
    // agente del run que se está cerrando, no los del siguiente run.
    if (summary) {
      root.lastCompletedTurn = {
        requestText: run.requestText || root.runRequestText || "",
        resultText: summary,
        agentName:
          run.requestAgentName || root.runAgentName || run.finalAgent || root.agentName || "",
        modelName: run.finalModel || root.modelName || "",
        completedAt: Date.now(),
      };
    }

    root.completedTasks += 1;
    root.currentText = "";
    root.currentTextChunks.length = 0;
    root.lastCompletedText = "";
    root.lastOfferedResultText = "";
    root.executing = false;
    root.running = false;
    services.eventSupport.resetStartNoticeForNextRun(root);
    run.finalPending = false;
    run.finalized = true;
    run.completedAt = Date.now();
    if (run.timer) {
      clearTimeout(run.timer);
      run.timer = null;
    }
    void Promise.resolve(services.dashboard?.finalizeRequest?.(run.rootID, run.startedAt)).catch(
      (error: unknown) => {
        services.logger.debug("No se pudo cerrar el panel de la solicitud:", error);
      },
    );
  }

  async function evaluateRunCompletion(rootID: string, generation: number): Promise<void> {
    const run = services.runsByRootSessionID.get(rootID);
    if (!run || run.generation !== generation || run.finalized) return;
    if (services.isShuttingDown || services.abortController.signal.aborted) return;
    run.pollCount += 1;
    if (run.pollCount > 10000) {
      // Protección ante un árbol que nunca se estabiliza: no se envía nada.
      scheduleRunEvaluation(rootID, generation, CONFIG.COMPLETION_WATCHDOG_MS);
      return;
    }

    const tree = await loadSessionTree(rootID, true);
    const currentRun = services.runsByRootSessionID.get(rootID);
    if (!currentRun || currentRun !== run || run.generation !== generation || run.finalized) return;

    const rootState = services.sessionStatesByID.get(rootID);
    if (!rootState) return;

    if (rootState.lastOutcome === "failed" || rootState.lastOutcome === "interrupted") {
      run.finalized = true;
      run.completedAt = Date.now();
      if (run.timer) {
        clearTimeout(run.timer);
        run.timer = null;
      }
      await notifyRunTerminalFromSessionInfo(run, rootState, tree);
      return;
    }

    if (rootState.lastOutcome === "succeeded" && !run.finalPending) {
      markRunReadyToFinalize(run, rootState);
    }
    if (run.finalPending && rootState.lastOutcome === "") {
      // Un nuevo paso/ciclo invalidó el éxito anterior. Hay que esperar una
      // nueva confirmación de OpenCode; el outcome real también se consulta
      // en el siguiente watchdog.
      run.finalPending = false;
      scheduleRunEvaluation(rootID, generation, CONFIG.COMPLETION_WATCHDOG_MS);
      return;
    }
    if (!run.finalPending) {
      scheduleRunEvaluation(rootID, generation, CONFIG.COMPLETION_WATCHDOG_MS);
      return;
    }

    // Fallback para runtimes sin experimental.idle: se espera brevemente a
    // que la raíz esté idle. Nunca sustituye a la comprobación del árbol.
    if (
      !services.isSessionIdleHookRegistered &&
      !run.waitAttempted &&
      typeof services.ctx?.session?.wait === "function"
    ) {
      run.waitAttempted = true;
      try {
        await Promise.race([
          Promise.resolve(services.ctx.session.wait({ sessionID: rootID })),
          sleep(CONFIG.SESSION_WAIT_TIMEOUT_MS),
        ]);
      } catch (error) {
        services.logger.warn(
          "[telegram-notify] ctx.session.wait falló o no está disponible; se continúa con la verificación del árbol:",
          error,
        );
      }
      const waitedRun = services.runsByRootSessionID.get(rootID);
      if (!waitedRun || waitedRun !== run || run.finalized) return;
    }

    const busyReasons = await collectTreeBusyReasons(tree);
    if (busyReasons.length > 0) {
      scheduleRunEvaluation(rootID, generation, CONFIG.COMPLETION_POLL_MS);
      return;
    }

    const now = Date.now();
    let lastActivity = run.lastActivityAt;
    for (const id of tree) {
      lastActivity = Math.max(
        lastActivity,
        services.sessionStatesByID.get(id)?.lastActivityAt || 0,
      );
    }
    const quietFor = now - lastActivity;
    if (quietFor < CONFIG.SUCCESS_SETTLE_MS) {
      scheduleRunEvaluation(rootID, generation, Math.max(250, CONFIG.SUCCESS_SETTLE_MS - quietFor));
      return;
    }

    // Última comprobación antes de publicar: el árbol pudo cambiar durante
    // las consultas asíncronas.
    const finalTree = await loadSessionTree(rootID, true, true);
    const finalBusy = await collectTreeBusyReasons(finalTree);
    const finalRun = services.runsByRootSessionID.get(rootID);
    const finalRoot = services.sessionStatesByID.get(rootID);
    if (!finalRun || finalRun !== run || run.finalized) return;
    if (!finalRoot || finalRoot.lastOutcome !== "succeeded") {
      run.finalPending = false;
      scheduleRunEvaluation(rootID, generation, CONFIG.COMPLETION_WATCHDOG_MS);
      return;
    }
    if (finalBusy.length > 0) {
      scheduleRunEvaluation(rootID, generation, CONFIG.COMPLETION_POLL_MS);
      return;
    }
    await sendRunFinalNotification(run, finalTree);
  }

  return {
    applySessionInfo: sessionInfo.applyInfo,
    applySessionSummary: sessionInfo.applySummary,
    refreshSessionInfo,
    loadSessionTree,
    collectTreeSessionIDs,
    rootAncestorID,
    isSubagentSession,
    canSessionEmitFinalNotice,
    clearParentBackgroundReference,
    scheduleTreeReevaluation,
    findTopRootSessionID,
    findRunRootSessionID,
    loadAgentCatalog,
    resolveModeAgent,
    pruneFinalizedRuns: pruner.pruneFinalizedRuns,
    ensureRunState,
    noteTreeActivity,
    scheduleRunEvaluation,
    markRunReadyToFinalize,
    invalidatePermissionListCache,
    invalidateChildListCache,
    collectTreeBusyReasons,
    storeFinalResult,
    sendRunFinalNotification,
    flushPermissionReport: runReport.flush,
    evaluateRunCompletion,
    describeRunStatus: runStatus.describe,
    handleExperimentalIdle,
    sessionHasOpenPermissionRequest,
  };
}
