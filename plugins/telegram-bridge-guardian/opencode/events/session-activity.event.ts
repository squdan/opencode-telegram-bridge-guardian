/*
 * Handler de estado e inactividad de sesión.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * `session.status` y `session.idle` comparten el mismo flujo de actualización
 * de estado; idle además limpia la cola de entrada.
 */
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../event-handler";

/**
 * Cuándo se ejecuta:
 *  - cambia el estado de la sesión o queda idle.
 *
 * Efectos:
 *  - Actualiza el estado y programa la reevaluación del árbol.
 */
export class SessionActivityEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.status", "session.idle"] as const;

  async handle(context: OpenCodeEventContext): Promise<void> {
    const { sessionID, session, runtimeEvent } = context;
    if (!session || runtimeEvent.type !== "activity") return;

    if (runtimeEvent.status === "idle") {
      session.status = "idle";
      session.infoBusy = false;
      session.executing = false;
      session.running = false;
      session.lastIdleAt = Date.now();
      if (runtimeEvent.idle) session.pendingInbox.clear();
    } else if (runtimeEvent.status === "busy") {
      session.status = "busy";
      session.executing = true;
      session.running = true;
    } else if (runtimeEvent.status === "retry") {
      session.status = "retry";
      session.executing = true;
      session.running = true;
    }
    // El flag de aviso de inicio pertenece a la ejecución, no al estado idle:
    // aquí solo se cancela el timer pendiente para no anunciar un inicio tras
    // el cierre. El reset real ocurre al arrancar otra ejecución.
    if (!session.running) this.services.eventSupport.clearStartNoticeTimer(session);
    this.services.sessionTree.scheduleTreeReevaluation(sessionID, 0);
  }
}
