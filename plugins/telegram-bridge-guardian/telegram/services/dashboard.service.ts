/*
 * Panel de seguimiento fijado por solicitud.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Cada solicitud de una sesión raíz tiene su propio mensaje, editado con
 * throttling. Al empezar otra solicitud se desfija el anterior y se fija el
 * nuevo; el anterior conserva su estado final en el chat. Varias sesiones
 * pueden mantener un dashboard cada una. No sustituye a las tarjetas
 * accionables.
 */
import { CONFIG, TELEGRAM_CHAT_ID } from "../../shared/config";
import { t } from "../../shared/i18n/index";
import type { PluginServices } from "../../kernel/plugin-services";
import type { SessionState } from "../../opencode/types";
import {
  buildStatusCard,
  buildStatusDetails,
  type StatusKind,
  type StatusSnapshot,
} from "../presentation/cards/status";
import {
  buildAutoApprovalDetail,
  buildAutoApprovalList,
  buildRequestAuditDetail,
  buildRequestAuditList,
} from "../presentation/cards/audit";
import type { CardContext } from "../presentation/cards/common";
import { mapWithConcurrency } from "../../shared/async";

type DashboardEntry = {
  key: string;
  sessionID: string;
  requestStartedAt: number;
  messageID: number;
  finalized: boolean;
  pinned: boolean;
  pinOrder: number;
  updatedAt: number;
  lastText: string;
  lastMarkup: string;
  lastRefreshAt: number;
  /** Snapshot en memoria de la solicitud original, si sigue disponible. */
  requestToken?: string;
  /** Serializa ediciones de la misma entrada para no duplicar envíos. */
  queue: Promise<boolean>;
};

type PersistedEntry = {
  sessionID: string;
  requestStartedAt: number;
  messageID: number;
  finalized: boolean;
  pinned: boolean;
  pinOrder: number;
  updatedAt: number;
};

type PersistedState = {
  version: 1;
  entries: PersistedEntry[];
};

function storageKey(): string {
  return `telegram.dashboard.v2.${TELEGRAM_CHAT_ID || "sin-chat"}`;
}

function legacyStorageKey(): string {
  return `telegram.dashboard.${TELEGRAM_CHAT_ID || "sin-chat"}`;
}

function entryKey(sessionID: string, requestStartedAt: number): string {
  return `${sessionID}:${requestStartedAt}`;
}

function positiveNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function parsePersisted(value: unknown): PersistedState | null {
  let raw: unknown = value;
  if (typeof value === "string") {
    try {
      raw = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== "object") return null;
  const object = raw as { version?: unknown; entries?: unknown };
  if (object.version !== 1 || !Array.isArray(object.entries)) return null;
  const entries: PersistedEntry[] = [];
  for (const item of object.entries) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const sessionID = typeof entry.sessionID === "string" ? entry.sessionID.trim() : "";
    const requestStartedAt = positiveNumber(entry.requestStartedAt);
    const messageID = positiveNumber(entry.messageID);
    if (!sessionID || !requestStartedAt || !messageID) continue;
    entries.push({
      sessionID,
      requestStartedAt,
      messageID,
      finalized: entry.finalized === true,
      pinned: entry.pinned === true,
      pinOrder: positiveNumber(entry.pinOrder),
      updatedAt: positiveNumber(entry.updatedAt),
    });
  }
  return { version: 1, entries };
}

export function createDashboard(services: PluginServices) {
  const entries = new Map<string, DashboardEntry>();
  const activeBySession = new Map<string, string>();
  let pinnedKeys: string[] = [];
  let legacyMessageID = 0;
  let pinSequence = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastScheduleAt = 0;
  let loading: Promise<void> | null = null;

  async function doLoad(): Promise<void> {
    try {
      const stored = await services.ctx.storage?.get?.(storageKey());
      const parsed = parsePersisted(stored);
      if (parsed) {
        for (const item of parsed.entries) {
          const key = entryKey(item.sessionID, item.requestStartedAt);
          entries.set(key, {
            key,
            sessionID: item.sessionID,
            requestStartedAt: item.requestStartedAt,
            messageID: item.messageID,
            finalized: item.finalized,
            pinned: item.pinned,
            pinOrder: item.pinOrder,
            updatedAt: item.updatedAt,
            lastText: "",
            lastMarkup: "",
            lastRefreshAt: 0,
            queue: Promise.resolve(false),
          });
          pinSequence = Math.max(pinSequence, item.pinOrder);
        }
        pinnedKeys = [...entries.values()]
          .filter((entry) => entry.pinned)
          .sort((left, right) => left.pinOrder - right.pinOrder)
          .map((entry) => entry.key);
      }
    } catch (error) {
      services.logger.debug("No se pudo recuperar el registro de paneles:", error);
    }
    // La versión anterior guardaba un único messageID por chat. Se desfija una
    // sola vez al empezar la siguiente solicitud para no dejar un panel huérfano.
    if (!entries.size) {
      try {
        const stored = await services.ctx.storage?.get?.(legacyStorageKey());
        if (typeof stored === "number" && Number.isFinite(stored) && stored > 0) {
          legacyMessageID = stored;
        }
      } catch (error) {
        services.logger.debug("No se pudo recuperar el panel anterior:", error);
      }
    }
    for (const entry of entries.values()) {
      const currentKey = activeBySession.get(entry.sessionID);
      const current = currentKey ? entries.get(currentKey) : undefined;
      if (!current || entry.requestStartedAt > current.requestStartedAt) {
        activeBySession.set(entry.sessionID, entry.key);
      }
    }
  }

  function load(): Promise<void> {
    if (!loading) loading = doLoad();
    return loading;
  }

  async function persist(): Promise<void> {
    prune();
    const state: PersistedState = {
      version: 1,
      entries: [...entries.values()].map((entry) => ({
        sessionID: entry.sessionID,
        requestStartedAt: entry.requestStartedAt,
        messageID: entry.messageID,
        finalized: entry.finalized,
        pinned: entry.pinned,
        pinOrder: entry.pinOrder,
        updatedAt: entry.updatedAt,
      })),
    };
    try {
      await services.ctx.storage?.set?.(storageKey(), JSON.stringify(state));
    } catch (error) {
      services.logger.debug("No se pudo persistir el registro de paneles:", error);
    }
  }

  function prune(): void {
    const limit = Math.max(1, Number(CONFIG.DASHBOARD_HISTORY_LIMIT) || 50);
    if (entries.size <= limit) return;
    const active = new Set(activeBySession.values());
    const candidates = [...entries.values()]
      .filter((entry) => !active.has(entry.key))
      .sort((left, right) => left.requestStartedAt - right.requestStartedAt);
    let remaining = entries.size;
    for (const entry of candidates) {
      if (remaining <= limit) break;
      entries.delete(entry.key);
      pinnedKeys = pinnedKeys.filter((key) => key !== entry.key);
      remaining -= 1;
    }
  }

  function contextFor(state: SessionState | undefined): CardContext {
    return {
      project: state?.projectLabel || services.projectName,
      branch: state?.branchName || services.currentGitBranch,
      model: state?.modelName || t("common.unknown"),
      agent: services.displayAgent(state?.agentName || "") || t("common.unknown"),
    };
  }

  function pendingForTree(tree: Set<string>): { permissions: number; forms: number } {
    const permissions = [...services.pendingPermissionCardsByToken.values()]
      .filter((pending) => tree.has(pending.sessionID))
      .reduce((total, pending) => total + pending.requestIDs.length, 0);
    const forms = [...tree].filter((id) => services.pendingFormTitleBySessionID.has(id)).length;
    return { permissions, forms };
  }

  function pickSessionID(preferred?: string): string {
    if (preferred) return preferred;
    const active = services.getActiveSessionID();
    if (active) return active;
    // La sesión con una interacción pendiente tiene prioridad sobre una que
    // solo está ejecutando: es la que requiere al usuario.
    for (const pending of services.pendingPermissionCardsByToken.values()) {
      if (pending.sessionID) return pending.sessionID;
    }
    for (const sessionID of services.pendingFormTitleBySessionID.keys()) {
      if (sessionID) return sessionID;
    }
    let candidate = "";
    let candidateAt = 0;
    for (const [sessionID, state] of services.sessionStatesByID) {
      const at = Math.max(state.lastActivityAt || 0, state.startedAt || 0);
      if (at >= candidateAt) {
        candidate = sessionID;
        candidateAt = at;
      }
    }
    return candidate;
  }

  function buildSnapshot(sessionID: string): StatusSnapshot | null {
    if (!sessionID) return null;
    const state = services.sessionStatesByID.get(sessionID) || services.getOrCreateSessionState(sessionID);
    if (!state) return null;
    const run = services.runsByRootSessionID.get(sessionID);
    const tree = services.sessionTree.collectTreeSessionIDs(sessionID);
    const now = Date.now();
    const startedAt = run?.startedAt || state.startedAt || state.lastActivityAt || now;
    const endedAt =
      run?.finalized && run.completedAt
        ? run.completedAt
        : !state.running && !state.executing && state.lastOutcome
          ? Math.max(state.lastIdleAt || 0, state.lastActivityAt || 0, startedAt)
          : now;
    const durationMs = Math.max(0, endedAt - startedAt);

    let lastActivityAt = state.lastActivityAt || 0;
    let shells = 0;
    let queued = 0;
    let background = 0;
    for (const id of tree) {
      const item = services.sessionStatesByID.get(id);
      if (!item) continue;
      lastActivityAt = Math.max(lastActivityAt, item.lastActivityAt || 0);
      shells += item.activeShells.size;
      queued += item.pendingInbox.size;
      background += item.idleBackground.size;
    }
    if (!lastActivityAt) lastActivityAt = startedAt;
    const { permissions, forms } = pendingForTree(tree);
    const children = [...tree].filter((id) => id !== sessionID);
    const activeSubagents = children.filter((id) => {
      const item = services.sessionStatesByID.get(id);
      return Boolean(
        item && (item.executing || item.running || item.status === "busy" || item.status === "retry"),
      );
    }).length;

    const running =
      Boolean(
        state.executing || state.running || state.status === "busy" || state.status === "retry",
      ) || Boolean(run && !run.finalized);
    let statusKind: StatusKind = "idle";
    if (state.status === "retry") statusKind = "retry";
    else if (forms > 0 && !run?.finalized) statusKind = "waiting_form";
    else if (permissions > 0 && !run?.finalized) statusKind = "waiting_permission";
    else if (running) statusKind = "running";
    else if (state.lastOutcome === "failed") statusKind = "failed";
    else if (state.lastOutcome === "interrupted") statusKind = "interrupted";
    else if (state.lastOutcome === "succeeded" || run?.finalized) statusKind = "succeeded";

    const tools = [...new Set([...state.toolNames.values()])].slice(-3);
    const decisions = services.decisionAudit?.counts?.(sessionID);
    const auditEntries = services.auditLog?.listBySession?.(sessionID, 100);
    const auditCount = auditEntries
      ? auditEntries.length
      : decisions
        ? decisions.manualApproved + decisions.autoApproved + decisions.manualRejected
        : 0;

    return {
      sessionID,
      title: state.title,
      context: contextFor(state),
      status: statusKind,
      durationMs,
      lastActivityMs: Math.max(0, now - lastActivityAt),
      pendingPermissions: permissions,
      pendingForms: forms,
      subagents: children.length,
      activeSubagents,
      shells,
      queued,
      background,
      tools,
      step: tools.length ? tools[tools.length - 1] : undefined,
      ...(decisions ? { decisions } : {}),
      auditCount,
      usage: state.usageKnown
        ? {
            inputTokens: state.inputTokens,
            outputTokens: state.outputTokens,
            totalCost: state.totalCost,
          }
        : undefined,
      updatedAt: now,
    };
  }

  function isRootSession(sessionID: string): boolean {
    try {
      return !services.sessionTree?.isSubagentSession?.(sessionID);
    } catch {
      return true;
    }
  }

  function getEntry(sessionID: string): DashboardEntry | undefined {
    const key = activeBySession.get(sessionID);
    return key ? entries.get(key) : undefined;
  }

  function createEntry(
    sessionID: string,
    requestStartedAt: number,
    requestToken?: string,
  ): DashboardEntry {
    const key = entryKey(sessionID, requestStartedAt);
    const existing = entries.get(key);
    if (existing) {
      if (requestToken) existing.requestToken = requestToken;
      return existing;
    }
    const entry: DashboardEntry = {
      key,
      sessionID,
      requestStartedAt,
      messageID: 0,
      finalized: false,
      pinned: false,
      pinOrder: 0,
      updatedAt: Date.now(),
      lastText: "",
      lastMarkup: "",
      lastRefreshAt: 0,
      requestToken,
      queue: Promise.resolve(false),
    };
    entries.set(key, entry);
    return entry;
  }

  async function unpinEntry(entry: DashboardEntry | undefined): Promise<void> {
    if (!entry?.messageID) return;
    if (CONFIG.DASHBOARD_PIN && typeof services.telegramClient.unpinChatMessage === "function") {
      await services.telegramClient.unpinChatMessage(entry.messageID);
    }
    entry.pinned = false;
    pinnedKeys = pinnedKeys.filter((key) => key !== entry.key);
  }

  async function unpinLegacy(): Promise<void> {
    if (!legacyMessageID) return;
    const messageID = legacyMessageID;
    legacyMessageID = 0;
    if (CONFIG.DASHBOARD_PIN && typeof services.telegramClient.unpinChatMessage === "function") {
      await services.telegramClient.unpinChatMessage(messageID);
    }
  }

  async function enforcePinCap(): Promise<void> {
    const limit = Math.max(1, Number(CONFIG.DASHBOARD_MAX_PINNED) || 10);
    while (pinnedKeys.length > limit) {
      const key = pinnedKeys.shift();
      if (!key) break;
      const entry = entries.get(key);
      if (!entry) continue;
      if (typeof services.telegramClient.unpinChatMessage === "function") {
        await services.telegramClient.unpinChatMessage(entry.messageID);
      }
      entry.pinned = false;
    }
  }

  async function pinEntry(entry: DashboardEntry): Promise<void> {
    if (!CONFIG.DASHBOARD_PIN || !entry.messageID) return;
    const pinned = await services.telegramClient.pinChatMessage(entry.messageID, true);
    if (!pinned) return;
    entry.pinned = true;
    pinSequence += 1;
    entry.pinOrder = pinSequence;
    pinnedKeys = pinnedKeys.filter((key) => key !== entry.key);
    pinnedKeys.push(entry.key);
    await enforcePinCap();
  }

  /** Registra una solicitud nueva y sustituye el panel fijado de esa sesión. */
  async function beginRequest(
    sessionID: string,
    requestStartedAt?: number,
    requestToken?: string,
  ): Promise<void> {
    if (!CONFIG.DASHBOARD_ENABLED || !sessionID || !isRootSession(sessionID)) return;
    await load();
    let startedAt = positiveNumber(requestStartedAt) || Date.now();
    let key = entryKey(sessionID, startedAt);
    const existing = entries.get(key);
    if (existing && !existing.finalized) {
      if (requestToken) existing.requestToken = requestToken;
      return;
    }
    if (existing?.finalized) {
      // La misma marca ya pertenece a una solicitud cerrada (evento de inicio
      // perdido). Se abre una entrada nueva para no reutilizar el panel final,
      // salvo que ya haya una solicitud posterior activa.
      const activeKey = activeBySession.get(sessionID);
      if (activeKey && activeKey !== key) return;
      startedAt = Date.now();
      key = entryKey(sessionID, startedAt);
      if (entries.get(key) && !entries.get(key)!.finalized) return;
    }

    const previous = getEntry(sessionID);
    if (previous && previous.key !== key) {
      previous.finalized = true;
      previous.updatedAt = Date.now();
      await unpinEntry(previous);
    }
    await unpinLegacy();
    const entry = createEntry(sessionID, startedAt, requestToken);
    entry.finalized = false;
    entry.updatedAt = Date.now();
    activeBySession.set(sessionID, key);
    await persist();
    schedule(undefined, 0);
  }

  /** Congela el panel de una solicitud con su estado final. */
  async function finalizeRequest(sessionID: string, requestStartedAt?: number): Promise<void> {
    if (!CONFIG.DASHBOARD_ENABLED || !sessionID) return;
    await load();
    const startedAt = positiveNumber(requestStartedAt);
    let entry = startedAt ? entries.get(entryKey(sessionID, startedAt)) : undefined;
    if (!entry) {
      // El inicio del run y el de la sesión pueden diferir unos milisegundos.
      // Se acepta la entrada activa solo si pertenece a este run y no a uno
      // posterior que ya haya empezado.
      const active = getEntry(sessionID);
      if (
        active &&
        !active.finalized &&
        (!startedAt || Math.abs(active.requestStartedAt - startedAt) <= 10_000)
      ) {
        entry = active;
      }
    }
    if (!entry) return;
    entry.finalized = true;
    entry.updatedAt = Date.now();
    await persist();
    try {
      await refreshEntry(entry, true);
    } catch (error) {
      services.logger.debug("No se pudo publicar el estado final del panel:", error);
    }
  }

  function refreshEntry(entry: DashboardEntry, force = false): Promise<boolean> {
    const run = entry.queue.then(() => doRefreshEntry(entry, force));
    entry.queue = run.catch(() => false);
    return run;
  }

  async function doRefreshEntry(entry: DashboardEntry, force = false): Promise<boolean> {
    if (!CONFIG.DASHBOARD_ENABLED || !services.isTelegramReady) return false;
    if (services.isShuttingDown || services.abortController.signal.aborted) return false;
    if (entry.finalized && !force) return false;
    const snapshot = buildSnapshot(entry.sessionID);
    if (!snapshot) return false;
    snapshot.requestFinalized = entry.finalized;
    snapshot.requestStartedAt = entry.requestStartedAt;
    snapshot.requestToken = entry.requestToken;
    const card = buildStatusCard(snapshot);
    const markup = JSON.stringify(card.replyMarkup || {});
    if (!force && card.text === entry.lastText && markup === entry.lastMarkup) return false;

    if (entry.messageID) {
      const edited =
        typeof services.telegramClient.editMessageText === "function"
          ? await services.telegramClient.editMessageText(
              entry.messageID,
              card.text,
              card.replyMarkup,
              { parseMode: "HTML" },
            )
          : { ok: false };
      if (edited.ok) {
        entry.lastText = card.text;
        entry.lastMarkup = markup;
        entry.lastRefreshAt = Date.now();
        return true;
      }
      // Solo un fallo permanente (mensaje borrado o chat cambiado) justifica
      // publicar otro panel. Un corte de red o un 5xx se reintenta sobre el
      // mismo mensaje para no duplicarlo ni desfijarlo.
      if (!edited.notFound) return false;
      entry.messageID = 0;
      if (entry.finalized) {
        await persist();
        return false;
      }
    }

    const sent =
      typeof services.telegramClient.sendMessageEx === "function"
        ? await services.telegramClient.sendMessageEx(card.text, card.replyMarkup, {
            parseMode: "HTML",
            disableNotification: true,
          })
        : {
            ok: await services.telegramClient.sendMessage(card.text, card.replyMarkup),
            messageId: null,
          };
    if (!sent.ok || !sent.messageId) return false;
    entry.messageID = sent.messageId;
    entry.lastText = card.text;
    entry.lastMarkup = markup;
    entry.lastRefreshAt = Date.now();
    entry.updatedAt = Date.now();
    await pinEntry(entry);
    await persist();
    return true;
  }

  async function ensureRunningDashboards(): Promise<void> {
    for (const [sessionID, state] of services.sessionStatesByID) {
      if (!isRootSession(sessionID)) continue;
      if (!(state.running || state.executing || state.status === "busy" || state.status === "retry")) {
        continue;
      }
      const current = getEntry(sessionID);
      if (current && !current.finalized) continue;
      const startedAt =
        Math.max(state.startedAt || 0, state.runRequestAt || 0) || Date.now();
      await beginRequest(sessionID, startedAt);
    }
  }

  async function refresh(force = false, sessionID?: string): Promise<boolean> {
    if (!CONFIG.DASHBOARD_ENABLED || !services.isTelegramReady) return false;
    if (services.isShuttingDown || services.abortController.signal.aborted) return false;
    await load();
    if (sessionID) {
      const entry = getEntry(sessionID);
      if (!entry) return false;
      try {
        return await refreshEntry(entry, force);
      } catch (error) {
        services.logger.debug("No se pudo actualizar el panel de la solicitud:", error);
        return false;
      }
    }
    const activeEntries = [...entries.values()].filter((entry) => !entry.finalized);
    const results = await mapWithConcurrency(activeEntries, 2, async (entry) => {
      try {
        return await refreshEntry(entry, force);
      } catch (error) {
        services.logger.debug("No se pudo actualizar el panel de una solicitud:", error);
        return false;
      }
    });
    let changed = results.some(Boolean);
    if (!changed) {
      try {
        await ensureRunningDashboards();
      } catch (error) {
        services.logger.debug("No se pudo registrar el panel de una sesión activa:", error);
      }
      const newEntries = [...entries.values()].filter((entry) => !entry.finalized);
      const newResults = await mapWithConcurrency(newEntries, 2, async (entry) => {
        try {
          return await refreshEntry(entry, force);
        } catch (error) {
          services.logger.debug("No se pudo actualizar el panel de una solicitud:", error);
          return false;
        }
      });
      changed = newResults.some(Boolean);
    }
    return changed;
  }

  function schedule(_sessionID?: string, delayMs?: number): void {
    if (!CONFIG.DASHBOARD_ENABLED) return;
    if (timer) return;
    const elapsed = Date.now() - lastScheduleAt;
    const delay =
      delayMs ?? Math.max(0, Math.min(CONFIG.DASHBOARD_UPDATE_MS, CONFIG.DASHBOARD_UPDATE_MS - elapsed));
    timer = setTimeout(() => {
      timer = null;
      lastScheduleAt = Date.now();
      void refresh().catch((error: unknown) => {
        services.logger.debug("No se pudo actualizar el panel:", error);
      });
    }, delay);
  }

  async function sendDetails(
    sessionID?: string,
    callbackID?: string,
  ): Promise<void> {
    const target = pickSessionID(sessionID);
    if (!target) {
      if (callbackID)
        await services.telegramClient.answerCallback(callbackID, t("status.idle_no_session"));
      return;
    }
    if (callbackID)
      await services.telegramClient.answerCallback(callbackID, t("callback.showing_details"));
    const snapshot = buildSnapshot(target);
    if (!snapshot) return;
    snapshot.requestToken = getEntry(target)?.requestToken;
    const card = buildStatusDetails(snapshot, "", {
      canInterrupt: services.getActiveSessionID() === target,
    });
    if (typeof services.telegramClient.sendMessageEx === "function") {
      await services.telegramClient.sendMessageEx(card.text, card.replyMarkup, {
        parseMode: "HTML",
      });
    } else {
      await services.telegramClient.sendMessage(card.text, card.replyMarkup);
    }
  }

  async function sendAutoApprovals(
    sessionID?: string,
    callbackID?: string,
  ): Promise<void> {
    const target = pickSessionID(sessionID);
    if (!target) {
      if (callbackID)
        await services.telegramClient.answerCallback(callbackID, t("status.idle_no_session"));
      return;
    }
    if (callbackID)
      await services.telegramClient.answerCallback(callbackID, t("callback.showing_details"));
    const state = services.sessionStatesByID.get(target);
    const entries = (services.decisionAudit?.listBySession?.(target, 30) || [])
      .filter((entry) => entry.kind === "auto-approved")
      .slice(0, 10);
    const card = buildAutoApprovalList(target, entries, contextFor(state));
    if (typeof services.telegramClient.sendMessageEx === "function") {
      await services.telegramClient.sendMessageEx(card.text, card.replyMarkup, {
        parseMode: "HTML",
      });
    } else {
      await services.telegramClient.sendMessage(card.text, card.replyMarkup);
    }
  }

  async function sendRequestAudit(
    sessionID?: string,
    callbackID?: string,
    offset = 0,
  ): Promise<void> {
    const target = pickSessionID(sessionID);
    if (!target) {
      if (callbackID)
        await services.telegramClient.answerCallback(callbackID, t("status.idle_no_session"));
      return;
    }
    if (callbackID)
      await services.telegramClient.answerCallback(callbackID, t("callback.showing_details"));
    const state = services.sessionStatesByID.get(target);
    const entries = services.auditLog?.listBySession?.(target, 50) || [];
    const card = buildRequestAuditList(target, entries, contextFor(state), {
      requestToken: getEntry(target)?.requestToken,
      offset,
    });
    if (typeof services.telegramClient.sendMessageEx === "function") {
      await services.telegramClient.sendMessageEx(card.text, card.replyMarkup, {
        parseMode: "HTML",
      });
    } else {
      await services.telegramClient.sendMessage(card.text, card.replyMarkup);
    }
  }

  async function sendRequestAuditDetail(
    id: string,
    callbackID?: string,
  ): Promise<void> {
    const entry = services.auditLog?.get?.(id);
    if (!entry) {
      if (callbackID)
        await services.telegramClient.answerCallback(
          callbackID,
          t("audit.detail_not_found"),
        );
      await services.telegramClient.sendMessage(t("audit.detail_not_found"));
      return;
    }
    if (callbackID)
      await services.telegramClient.answerCallback(callbackID, t("callback.showing_details"));
    const state = services.sessionStatesByID.get(entry.sessionID);
    const sessionEntries = services.auditLog?.listBySession?.(entry.sessionID, 50) || [];
    const entryIndex = sessionEntries.findIndex((item) => item.id === entry.id);
    const backOffset = entryIndex >= 0 ? Math.floor(entryIndex / 9) * 9 : 0;
    const card = buildRequestAuditDetail(entry, contextFor(state), { backOffset });
    if (typeof services.telegramClient.sendMessageEx === "function") {
      await services.telegramClient.sendMessageEx(card.text, card.replyMarkup, {
        parseMode: "HTML",
      });
    } else {
      await services.telegramClient.sendMessage(card.text, card.replyMarkup);
    }
  }

  async function sendAutoApprovalDetail(
    id: string,
    callbackID?: string,
  ): Promise<void> {
    const entry = services.decisionAudit?.get?.(id);
    if (!entry) {
      if (callbackID)
        await services.telegramClient.answerCallback(callbackID, t("permission.audit_not_found"));
      await services.telegramClient.sendMessage(t("permission.audit_not_found"));
      return;
    }
    if (callbackID)
      await services.telegramClient.answerCallback(callbackID, t("callback.showing_details"));
    const state = services.sessionStatesByID.get(entry.sessionID);
    const card = buildAutoApprovalDetail(entry, contextFor(state));
    if (typeof services.telegramClient.sendMessageEx === "function") {
      await services.telegramClient.sendMessageEx(card.text, card.replyMarkup, {
        parseMode: "HTML",
      });
    } else {
      await services.telegramClient.sendMessage(card.text, card.replyMarkup);
    }
  }

  /** Pausa el temporizador sin perder el estado (tests y reinicios internos). */
  function stop(): void {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  /** Limpieza definitiva al descargar el plugin. */
  function reset(): void {
    stop();
    entries.clear();
    activeBySession.clear();
    pinnedKeys = [];
    legacyMessageID = 0;
    pinSequence = 0;
    lastScheduleAt = 0;
    loading = null;
  }

  return {
    loadMessageID: load,
    beginRequest,
    finalizeRequest,
    refresh,
    schedule,
    sendDetails,
    sendRequestAudit,
    sendRequestAuditDetail,
    sendAutoApprovals,
    sendAutoApprovalDetail,
    stop,
    reset,
    /** Solo para diagnóstico/tests. */
    snapshot: (sessionID?: string) => {
      const target = pickSessionID(sessionID);
      return target ? buildSnapshot(target) : null;
    },
    /** Solo para diagnóstico/tests: solicitudes registradas. */
    registered: () =>
      [...entries.values()].map((entry) => ({
        sessionID: entry.sessionID,
        requestStartedAt: entry.requestStartedAt,
        messageID: entry.messageID,
        finalized: entry.finalized,
        pinned: entry.pinned,
      })),
  };
}
