/*
 * Handler de evento(s): "session.deleted".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - se elimina una sesión.
 *
 * Efectos:
 *  - Limpia estado, permisos, inputs y runs asociados.
 */
export class SessionDeletedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.deleted"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, runtimeEvent } = context;

    if (runtimeEvent.type === "session.deleted") {
      if (sessionID) {
        const rootID = services.sessionTree.rootAncestorID(sessionID);
        services.sessionTree.clearParentBackgroundReference(sessionID);
        services.sessionStatesByID.delete(sessionID);
        services.decisionAudit?.clearSession?.(sessionID);
        services.sessionTree.invalidatePermissionListCache(sessionID);
        services.sessionTree.invalidateChildListCache(sessionID);
        services.knownRootSessions.delete(sessionID);
        services.confirmedRootSessionIDs.delete(sessionID);
        services.pendingFormTitleBySessionID.delete(sessionID);
        services.expectedAgentChangesBySessionID.delete(sessionID);
        services.interruptNoticeSuppressionUntilBySessionID.delete(sessionID);
        for (const key of [...services.capturedToolInputsBySessionAndCall.keys()]) {
          if (key.startsWith(`${sessionID}:`))
            services.capturedToolInputsBySessionAndCall.delete(key);
        }
        for (const key of [...services.streamingToolInputBuffersBySessionAndCall.keys()]) {
          if (key.startsWith(`${sessionID}:`))
            services.streamingToolInputBuffersBySessionAndCall.delete(key);
        }
        for (const [token, pending] of [...services.pendingPermissionCardsByToken.entries()]) {
          if (pending.sessionID === sessionID)
            services.permissionManager.removePendingPermission(token);
        }
        const deletedRun = services.runsByRootSessionID.get(sessionID);
        if (deletedRun) {
          if (deletedRun.timer) clearTimeout(deletedRun.timer);
          services.runsByRootSessionID.delete(sessionID);
        }
        const rootRun = services.runsByRootSessionID.get(rootID);
        if (rootRun) rootRun.outcomes.delete(sessionID);
        if (services.activeSessionID === sessionID) services.activeSessionID = "";
        if (rootID !== sessionID) services.sessionTree.scheduleTreeReevaluation(rootID, 0);
      }
      return;
    }
  }
}
