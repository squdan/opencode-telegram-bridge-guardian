/*
 * Handler de evento(s): "session.tool.called".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - se llama a una herramienta.
 *
 * Efectos:
 *  - Captura el input seguro y envía el progreso pendiente.
 */
export class ToolCalledEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.tool.called"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, runtimeEvent } = context;

    if (runtimeEvent.type === "tool" && runtimeEvent.phase === "called") {
      if (session && sessionID) {
        const id = runtimeEvent.callID || "";
        const name = runtimeEvent.name || session.toolNames.get(id);
        if (id) {
          if (name) session.toolNames.set(id, name);
          if (runtimeEvent.input && typeof runtimeEvent.input === "object") {
            services.permissionManager.setToolInput(
              sessionID,
              id,
              name || session.toolNames.get(id) || "",
              runtimeEvent.input,
            );
          }
        }
      }
      if (session) await services.eventSupport.flushPendingProgress(sessionID);
      return;
    }
  }
}
