/*
 * Serialización segura para logs y mensajes de diagnóstico.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) || String(value);
  } catch {
    return String(value);
  }
}
