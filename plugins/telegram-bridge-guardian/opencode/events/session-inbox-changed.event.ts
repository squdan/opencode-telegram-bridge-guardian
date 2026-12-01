/*
 * Handler de evento(s): "session.inbox.enqueued", "session.inbox.delivered", "session.inbox.cancelled".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 *
 * Los tres tipos actualizan el mismo conjunto de entradas en cola.
 */
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - una entrada en cola se entrega o cancela.
 *
 * Efectos:
 *  - Actualiza el conjunto de entradas pendientes y reevalúa el árbol.
 */
export class SessionInboxChangedEvent extends BaseOpenCodeEventHandler {
  readonly types = [
    "session.inbox.enqueued",
    "session.inbox.delivered",
    "session.inbox.cancelled",
  ] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, runtimeEvent } = context;

    if (runtimeEvent.type === "inbox") {
      if (session && sessionID) {
        const inboxID = runtimeEvent.inboxID || `inbox:${Date.now()}`;
        if (runtimeEvent.phase === "enqueued") {
          session.pendingInbox.add(inboxID);
          if (runtimeEvent.messageType === "user" && runtimeEvent.userText) {
            session.pendingUserRequestByInboxID.set(inboxID, {
              text: runtimeEvent.userText,
              createdAt: Date.now(),
            });
            services.eventSupport.clearRequestHistory(sessionID);
          }
        } else {
          session.pendingInbox.delete(inboxID);
          const pending = session.pendingUserRequestByInboxID.get(inboxID);
          if (pending) {
            session.pendingUserRequestByInboxID.delete(inboxID);
            if (runtimeEvent.phase === "delivered" && pending.text) {
              session.lastUserRequestText = pending.text;
              session.lastUserRequestAt = Date.now();
            }
          }
        }
        services.sessionTree.scheduleTreeReevaluation(sessionID, 0);
      }
      return;
    }
  }
}
