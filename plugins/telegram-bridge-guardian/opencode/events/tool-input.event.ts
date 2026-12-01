/*
 * Handler de evento(s): "session.tool.input.started", "session.tool.input.delta", "session.tool.input.ended".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 *
 * Started, delta y ended comparten el buffer de input de la herramienta.
 */
import { CONFIG } from "../../shared/config";
import { truncateText } from "../../shared/text";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - llega el input de una herramienta en streaming.
 *
 * Efectos:
 *  - Acumula el input y conserva solo campos seguros.
 */
export class ToolInputEvent extends BaseOpenCodeEventHandler {
  readonly types = [
    "session.tool.input.started",
    "session.tool.input.delta",
    "session.tool.input.ended",
  ] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, runtimeEvent } = context;

    if (runtimeEvent.type === "tool" && runtimeEvent.phase === "input" && runtimeEvent.inputPhase) {
      if (!session || !sessionID) return;
      const id = runtimeEvent.callID || "";
      const name = runtimeEvent.name || "";
      if (!id) return;
      const key = `${sessionID}:${id}`;
      if (name) session.toolNames.set(id, name);
      if (runtimeEvent.inputPhase === "started") {
        // session.tool.input.started solo aporta id y name; el input llega
        // por deltas efímeros y por el texto durable de input.ended.
        services.streamingToolInputBuffersBySessionAndCall.delete(key);
        services.streamingToolInputBuffersBySessionAndCall.set(key, {
          name: name || session.toolNames.get(id) || "",
          raw: "",
          updatedAt: Date.now(),
        });
        services.permissionManager.pruneToolInputs();
      } else if (runtimeEvent.inputPhase === "delta") {
        const delta = runtimeEvent.inputDelta || "";
        if (delta) {
          const current = services.streamingToolInputBuffersBySessionAndCall.get(key) || {
            name: name || session.toolNames.get(id) || "",
            raw: "",
            updatedAt: Date.now(),
          };
          const combined = current.raw + delta;
          current.raw =
            combined.length > CONFIG.TOOL_INPUT_MAX_CHARS
              ? combined.slice(0, CONFIG.TOOL_INPUT_MAX_CHARS)
              : combined;
          current.updatedAt = Date.now();
          services.streamingToolInputBuffersBySessionAndCall.delete(key);
          services.streamingToolInputBuffersBySessionAndCall.set(key, current);
          services.permissionManager.pruneToolInputs();
        }
      } else {
        // session.tool.input.ended expone `text`, no `input`/`arguments`.
        const authoritative = runtimeEvent.inputText?.trim() ? runtimeEvent.inputText : "";
        const current = services.streamingToolInputBuffersBySessionAndCall.get(key);
        const raw = truncateText(authoritative || current?.raw || "", CONFIG.TOOL_INPUT_MAX_CHARS);
        if (raw.trim().startsWith("{") || raw.trim().startsWith("[")) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
              services.permissionManager.setToolInput(
                sessionID,
                id,
                name || current?.name || session.toolNames.get(id) || "",
                parsed,
              );
            }
          } catch {
            // Input incompleto o no JSON: no se inventa ni se envía el raw.
          }
        }
        services.streamingToolInputBuffersBySessionAndCall.delete(key);
      }
      return;
    }
  }
}
