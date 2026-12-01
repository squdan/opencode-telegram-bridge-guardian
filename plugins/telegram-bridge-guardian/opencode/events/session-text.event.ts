/*
 * Handler de eventos de texto del asistente.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Los tres tipos comparten el mismo flujo de acumulación de texto y solo
 * cambian por la fase: inicio, delta o cierre.
 */
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../event-handler";

/**
 * Cuándo se ejecuta:
 *  - OpenCode emite texto del asistente.
 *
 * Efectos:
 *  - Acumula texto y lo cierra; no envía deltas parciales.
 */
export class SessionTextEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.text.started", "session.text.delta", "session.text.ended"] as const;

  async handle(context: OpenCodeEventContext): Promise<void> {
    const { session, runtimeEvent } = context;
    if (!session || runtimeEvent.type !== "text") return;

    if (runtimeEvent.phase === "started") {
      session.currentTextChunks.length = 0;
      session.currentText = "";
      return;
    }
    if (runtimeEvent.phase === "delta") {
      if (runtimeEvent.text) session.currentTextChunks.push(runtimeEvent.text);
      return;
    }
    const accumulated = session.currentTextChunks.join("");
    const completedText = runtimeEvent.text || accumulated || session.currentText;
    if (completedText) session.lastCompletedText = completedText;
    session.currentTextChunks.length = 0;
    session.currentText = "";
  }
}
