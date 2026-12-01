/*
 * Handler de evento(s): "session.renamed".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - una sesión cambia de título.
 *
 * Efectos:
 *  - Actualiza el título mostrado.
 */
export class SessionRenamedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.renamed"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, runtimeEvent } = context;

    if (runtimeEvent.type === "session.updated" && runtimeEvent.change === "renamed") {
      if (session && runtimeEvent.session.title) {
        session.title = runtimeEvent.session.title;
        services.knownRootSessions.set(sessionID, {
          sessionID,
          title: session.title,
          createdAt: services.knownRootSessions.get(sessionID)?.createdAt,
        });
      }
      return;
    }
  }
}
