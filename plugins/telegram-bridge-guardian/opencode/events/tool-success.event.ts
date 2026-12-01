/*
 * Handler de evento(s): "session.tool.success".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - una herramienta termina correctamente.
 *
 * Efectos:
 *  - Limpia el nombre de la herramienta y conserva el input el tiempo necesario.
 */
export class ToolSuccessEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.tool.success"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const { session, runtimeEvent } = context;

    if (runtimeEvent.type === "tool" && runtimeEvent.phase === "succeeded") {
      if (session) {
        const id = runtimeEvent.callID;
        if (id) session.toolNames.delete(id);
        // Conservamos el input un tiempo: permission.asked puede llegar después
        // de tool.input.ended/success en algunas secuencias del bus.
      }
      return;
    }
  }
}
