/*
 * Limpieza periódica de estado de sesiones y runs.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Mantiene acotados los mapas en memoria sin mezclar esta responsabilidad con
 * el árbol, los permisos o la presentación.
 */
import type { PluginServices } from "../../kernel/plugin-services";
import type { SessionState } from "../types";

const SESSION_STATE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_SESSION_STATES = 500;
const MAX_KNOWN_SESSIONS = 500;
const MAX_RUNS = 200;
const FINALIZED_RUN_TTL_MS = 10 * 60 * 1000;

export function createSessionPruner(
  services: PluginServices,
  permissionListCache: Map<string, { at: number; entries: any[] }>,
) {
  function pruneIdleState(): void {
    const now = Date.now();
    const sessionsWithPermissions = new Set(
      [...services.pendingPermissionCardsByToken.values()].map((pending) => pending.sessionID),
    );
    const isRemovable = (id: string, state?: SessionState): boolean => {
      if (id === services.activeSessionID) return false;
      const activeRun = services.runsByRootSessionID.get(id);
      if (activeRun && !activeRun.finalized) return false;
      if (!state) return true;
      if (state.executing || state.running) return false;
      if (
        state.activeShells.size > 0 ||
        state.pendingInbox.size > 0 ||
        state.idleBackground.size > 0
      )
        return false;
      if (sessionsWithPermissions.has(id) || services.pendingFormTitleBySessionID.has(id))
        return false;
      return true;
    };

    for (const [id, state] of [...services.sessionStatesByID.entries()]) {
      if (!isRemovable(id, state)) continue;
      const last = state.lastActivityAt || state.infoFetchedAt || services.pluginStartedAtMs;
      if (now - last > SESSION_STATE_TTL_MS) {
        services.sessionStatesByID.delete(id);
        services.decisionAudit?.clearSession?.(id);
      }
    }
    if (services.sessionStatesByID.size > MAX_SESSION_STATES) {
      const removable = [...services.sessionStatesByID.entries()]
        .filter(([id, state]) => isRemovable(id, state))
        .sort(
          (a, b) =>
            (a[1].lastActivityAt || a[1].infoFetchedAt || 0) -
            (b[1].lastActivityAt || b[1].infoFetchedAt || 0),
        );
      for (const [id] of removable) {
        if (services.sessionStatesByID.size <= MAX_SESSION_STATES) break;
        services.sessionStatesByID.delete(id);
        services.decisionAudit?.clearSession?.(id);
      }
    }

    if (services.knownRootSessions.size > MAX_KNOWN_SESSIONS) {
      const entries = [...services.knownRootSessions.entries()].filter(([id]) => {
        if (id === services.activeSessionID) return false;
        const run = services.runsByRootSessionID.get(id);
        return !run || run.finalized;
      });
      entries.sort(
        (a, b) => (Date.parse(a[1].createdAt || "") || 0) - (Date.parse(b[1].createdAt || "") || 0),
      );
      for (const [id] of entries) {
        if (services.knownRootSessions.size <= MAX_KNOWN_SESSIONS) break;
        services.knownRootSessions.delete(id);
      }
    }

    for (const [id, entry] of permissionListCache) {
      if (now - entry.at > 10000) permissionListCache.delete(id);
    }

    if (services.confirmedRootSessionIDs.size > 1000) {
      for (const id of [...services.confirmedRootSessionIDs]) {
        if (id === services.activeSessionID) continue;
        if (services.knownRootSessions.has(id) || services.sessionStatesByID.has(id)) continue;
        services.confirmedRootSessionIDs.delete(id);
      }
    }
  }

  function pruneFinalizedRuns(): void {
    const now = Date.now();
    for (const [rootID, run] of services.runsByRootSessionID) {
      if (run.finalized && run.completedAt && now - run.completedAt > FINALIZED_RUN_TTL_MS) {
        if (run.timer) clearTimeout(run.timer);
        services.runsByRootSessionID.delete(rootID);
      }
    }
    if (services.runsByRootSessionID.size > MAX_RUNS) {
      const finalized = [...services.runsByRootSessionID.values()]
        .filter((run) => run.finalized)
        .sort((a, b) => a.completedAt - b.completedAt);
      for (const run of finalized) {
        if (services.runsByRootSessionID.size <= MAX_RUNS) break;
        if (run.timer) clearTimeout(run.timer);
        services.runsByRootSessionID.delete(run.rootID);
      }
    }
    pruneIdleState();
  }

  return { pruneFinalizedRuns, pruneIdleState };
}
