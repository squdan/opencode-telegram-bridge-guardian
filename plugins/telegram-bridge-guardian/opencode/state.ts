/*
 * Estado de sesión y helpers de estado de la instancia de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as path from "node:path";
import { CONFIG } from "../shared/config";
import { resolveGitBranch } from "../shared/git";
import { isDirectoryInsideWorkspace } from "./services/session-workspace.service";
import type { IdleBackgroundWork, SessionState } from "./types";
import type { PluginServices } from "../kernel/plugin-services";
import { humanAgentLabel } from "./labels";

export function newSessionState(sessionID: string, title = "Sesión"): SessionState {
  return {
    sessionID,
    logRequestID: "",
    title,
    directory: "",
    projectLabel: "",
    parentID: "",
    forkOf: "",
    toolNames: new Map<string, string>(),
    running: false,
    executing: false,
    lastOutcome: "",
    status: "",
    infoBusy: null,
    lastActivityAt: 0,
    lastIdleAt: 0,
    activeShells: new Map<string, { command: string; startedAt: number }>(),
    pendingInbox: new Set<string>(),
    idleBackground: new Map<string, IdleBackgroundWork>(),
    idleHookSeen: false,
    infoFetchedAt: 0,
    infoFetching: false,
    modelName: "",
    agentName: "",
    branchName: "",
    currentText: "",
    currentTextChunks: [],
    lastCompletedText: "",
    lastCompletedTurn: null,
    runAgentName: "",
    lastAgentChange: null,
    includePlanContextForCurrentRun: false,
    lastUserRequestText: "",
    lastUserRequestAt: 0,
    runRequestText: "",
    runRequestAt: 0,
    pendingUserRequestByInboxID: new Map(),
    lastOfferedResultText: "",
    lastProgressText: "",
    lastProgressAt: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalCost: 0,
    usageKnown: false,
    completedTasks: 0,
    startedAt: null,
    startNoticeTimer: null,
    startNoticeSent: false,
    metadataWarningSent: false,
  };
}

export function accumulatedSessionText(session: SessionState): string {
  return session.currentTextChunks.length
    ? session.currentTextChunks.join("")
    : session.currentText;
}

export function nextPendingUserRequest(
  session: SessionState,
): { text: string; createdAt: number } | null {
  let next: { text: string; createdAt: number } | null = null;
  for (const item of session.pendingUserRequestByInboxID.values()) {
    if (!item.text) continue;
    if (!next || item.createdAt < next.createdAt) next = item;
  }
  return next;
}

/**
 * El contexto del plan solo se envía al run que empieza después de un cambio
 * plan→build y si el turno anterior era realmente plan. Un cambio build→plan o
 * un turno anterior de build no habilitan el contexto.
 */
export function shouldIncludePlanContextForRun(session: SessionState): boolean {
  const previousAgent = (session.lastCompletedTurn?.agentName || "").trim().toLowerCase();
  // El último cambio es la señal más reciente; `agentName` puede seguir siendo
  // el valor anterior si el evento de cambio llega justo después del prompt.
  const currentAgent = (session.lastAgentChange?.to || session.agentName || "")
    .trim()
    .toLowerCase();
  if (previousAgent !== "plan" || currentAgent !== "build") return false;
  // Si el evento de cambio se perdió, la transición plan→build ya es evidencia
  // suficiente. Si existe, no debe ser un cambio build→plan.
  const change = session.lastAgentChange;
  if (!change) return true;
  return (
    (change.from || "").trim().toLowerCase() === "plan" &&
    (change.to || "").trim().toLowerCase() === "build"
  );
}

export function requestTextForCurrentRun(session: SessionState): string {
  if (session.runRequestText) return session.runRequestText;
  const pending = nextPendingUserRequest(session);
  if (pending) return pending.text;
  // Un texto antiguo no debe atribuirse a una ejecución nueva. El fallback a
  // la API local cubre los casos en que el evento de inbox llegó tarde.
  if (
    session.lastUserRequestText &&
    session.lastUserRequestAt > 0 &&
    Date.now() - session.lastUserRequestAt <= 30000
  ) {
    return session.lastUserRequestText;
  }
  return "";
}

export function createSessionStateHelpers(services: PluginServices) {
  // `resolveGitBranch` hace recorrido de filesystem (y puede invocar git). El
  // árbol de sesiones lo consulta en cada refresco, así que se cachea por
  // directorio durante unos segundos.
  const BRANCH_CACHE_MS = 5000;
  const branchCache = new Map<string, { branch: string; at: number }>();

  function getOrCreateSessionState(sessionID: string): SessionState {
    return services.sessionStatesByID.getOrCreate(sessionID, () => {
      const session = newSessionState(sessionID);
      session.directory = services.workspaceRoot;
      session.projectLabel = services.projectName;
      session.branchName = services.currentGitBranch;
      return session;
    });
  }

  function getActiveSessionID(): string {
    if (!services.activeSessionID) return "";
    const state = services.sessionStatesByID.get(services.activeSessionID);
    if (
      CONFIG.ENFORCE_WORKSPACE_ISOLATION &&
      state?.directory &&
      !isDirectoryInsideWorkspace(services.workspaceRoot, state.directory)
    )
      return "";
    if (services.knownRootSessions.has(services.activeSessionID)) return services.activeSessionID;
    if (services.sessionStatesByID.has(services.activeSessionID)) return services.activeSessionID;
    return "";
  }

  function branchForDirectory(directory: string): string {
    const resolved = path.resolve(directory);
    const now = Date.now();
    const cached = branchCache.get(resolved);
    if (cached && now - cached.at < BRANCH_CACHE_MS) return cached.branch;

    const branch = resolveGitBranch(resolved);
    const value =
      branch || (resolved === path.resolve(services.workspaceRoot) ? services.currentGitBranch : "");
    branchCache.set(resolved, { branch: value, at: now });
    if (branchCache.size > 200) {
      const oldest = branchCache.keys().next().value;
      if (oldest) branchCache.delete(oldest);
    }
    return value;
  }

  function displayAgent(value: string): string {
    const id = value.trim();
    if (!id) return "";
    return services.agentDisplayNameByAgentID.get(id.toLowerCase()) || humanAgentLabel(id);
  }

  function versionLabel(): string {
    if (!services.openCodeVersionLabel) return "no detectada";
    return services.openCodeReleaseChannel
      ? `${services.openCodeVersionLabel} (${services.openCodeReleaseChannel})`
      : services.openCodeVersionLabel;
  }

  function sessionCreatedAt(entry: any): string {
    const raw =
      entry?.time?.created ??
      entry?.createdAt ??
      entry?.created_at ??
      entry?.created ??
      entry?.data?.time?.created;
    if (raw === undefined || raw === null || raw === "") return "";
    const date = typeof raw === "number" ? new Date(raw) : new Date(String(raw));
    return Number.isNaN(date.getTime()) ? "" : date.toISOString();
  }

  return {
    getOrCreateSessionState,
    getActiveSessionID,
    branchForDirectory,
    displayAgent,
    versionLabel,
    sessionCreatedAt,
  };
}
