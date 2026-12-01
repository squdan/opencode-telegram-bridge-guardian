/*
 * Registro de handlers de eventos de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Mantiene dos índices: por tipo nativo (compatibilidad) y por clave de evento
 * normalizado (despacho del contrato).
 */
import type { OpenCodeEventHandler } from "./event-handler";
import { normalizeOpenCodeEvent } from "./adapters/event-normalizer";
import { runtimeKeyOfEvent } from "./events/runtime-types";

function runtimeKeyOfRawType(rawType: string): string {
  return runtimeKeyOfEvent(normalizeOpenCodeEvent(rawType, {}, ""));
}

export class OpenCodeEventRegistry {
  private readonly handlersByEventType = new Map<string, OpenCodeEventHandler>();
  private readonly handlersByRuntimeKey = new Map<string, OpenCodeEventHandler>();

  constructor(handlers: readonly OpenCodeEventHandler[]) {
    for (const handler of handlers) {
      for (const type of handler.types) {
        this.handlersByEventType.set(type, handler);
        const key = runtimeKeyOfRawType(type);
        if (!this.handlersByRuntimeKey.has(key)) {
          this.handlersByRuntimeKey.set(key, handler);
        }
      }
    }
  }

  find(eventType: string): OpenCodeEventHandler | undefined {
    return this.handlersByEventType.get(eventType);
  }

  findByRuntimeKey(key: string): OpenCodeEventHandler | undefined {
    return this.handlersByRuntimeKey.get(key);
  }

  runtimeKeys(): string[] {
    return [...this.handlersByRuntimeKey.keys()];
  }
}
