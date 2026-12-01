/*
 * Handler de evento(s): "session.forked".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - una sesión se bifurca.
 *
 * Efectos:
 *  - Marca el fork como sesión independiente y despierta al padre.
 */
export class SessionForkedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.forked"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, runtimeEvent } = context;

    if (runtimeEvent.type === "session.updated" && runtimeEvent.change === "forked") {
      if (session) {
        // Un fork es una copia independiente, no un subagente.
        const oldParent = session.parentID;
        session.forkOf = runtimeEvent.session.parentID || sessionID;
        session.parentID = "";
        services.confirmedRootSessionIDs.delete(sessionID);
        services.sessionTree.invalidateChildListCache(oldParent || sessionID);
        if (oldParent) services.sessionTree.scheduleTreeReevaluation(oldParent, 0);
      }
      return;
    }
  }
}
