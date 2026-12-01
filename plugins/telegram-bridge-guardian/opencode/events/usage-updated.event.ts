/*
 * Handler de evento(s): "session.usage.updated", "session.usage.recorded".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 *
 * Los dos tipos representan la misma actualización de tokens y coste.
 */
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - OpenCode actualiza tokens o coste.
 *
 * Efectos:
 *  - Acumula las métricas de uso de la sesión.
 */
export class UsageUpdatedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.usage.updated", "session.usage.recorded"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { session, runtimeEvent } = context;

    if (runtimeEvent.type === "usage.updated") {
      if (!session) return;
      services.eventSupport.accumulateUsage(
        {
          input: runtimeEvent.inputTokens,
          output: runtimeEvent.outputTokens,
          cost: runtimeEvent.cost,
        },
        session,
      );
    }
  }
}
