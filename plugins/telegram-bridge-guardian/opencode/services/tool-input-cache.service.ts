/*
 * Caché de inputs de herramientas por sesión y llamada.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Mantiene solo campos seguros, con TTL y límite de entradas. No conoce
 * permisos ni tarjetas.
 */
import { safeToolInput } from "../policy/tool-input";

export type ToolInputEntry = {
  name: string;
  input: Record<string, string>;
  updatedAt: number;
};

export type ToolInputCache = {
  prune(force?: boolean): void;
  set(sessionID: string, toolID: string, name: string, input: unknown): void;
};

export function createToolInputCache<T extends { updatedAt: number }>(options: {
  captured: Map<string, ToolInputEntry>;
  streaming: Map<string, T>;
  ttlMs?: number;
  maxEntries?: number;
}): ToolInputCache {
  const ttlMs = options.ttlMs ?? 10 * 60 * 1000;
  const maxEntries = options.maxEntries ?? 200;
  let lastPruneAt = 0;

  function prune(force = false): void {
    const now = Date.now();
    if (force || now - lastPruneAt >= 2000) {
      lastPruneAt = now;
      for (const [key, value] of options.captured) {
        if (now - value.updatedAt > ttlMs) options.captured.delete(key);
      }
      for (const [key, value] of options.streaming) {
        if (now - value.updatedAt > ttlMs) options.streaming.delete(key);
      }
    }
    while (options.captured.size > maxEntries) {
      const oldest = options.captured.keys().next().value;
      if (!oldest) break;
      options.captured.delete(oldest);
    }
    while (options.streaming.size > maxEntries) {
      const oldest = options.streaming.keys().next().value;
      if (!oldest) break;
      options.streaming.delete(oldest);
    }
  }

  function set(sessionID: string, toolID: string, name: string, input: unknown): void {
    const safe = safeToolInput(input);
    if (!Object.keys(safe).length) return;
    const key = `${sessionID}:${toolID}`;
    options.captured.delete(key);
    options.captured.set(key, { name, input: safe, updatedAt: Date.now() });
    prune(true);
  }

  return { prune, set };
}
