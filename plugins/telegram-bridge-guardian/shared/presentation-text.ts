/*
 * Saneamiento y formato seguro de texto para cualquier superficie.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * No depende de Telegram: los canales que usan HTML pueden reutilizarlo y el
 * resto puede tratar el resultado como texto plano.
 */
import { redactSecrets } from "./redaction";
import { sanitizeDisplayText } from "./unicode";

export function sanitizeUserText(value: unknown): string {
  return redactSecrets(sanitizeDisplayText(String(value ?? "")));
}

export function escapeHtml(value: unknown): string {
  return sanitizeUserText(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function truncateEnd(value: unknown, max: number): string {
  const text = sanitizeUserText(value);
  if (text.length <= max) return text;
  if (max <= 1) return "…";
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** Recorta conservando inicio y final. */
export function truncateMiddle(value: unknown, max: number): string {
  const text = sanitizeUserText(value);
  if (text.length <= max) return text;
  if (max <= 3) return "…".slice(0, Math.max(1, max));
  const head = Math.ceil((max - 1) * 0.6);
  const tail = Math.max(0, max - 1 - head);
  return `${text.slice(0, head).trimEnd()}…${tail ? text.slice(-tail).trimStart() : ""}`;
}

/** Vista previa de una sola línea. */
export function oneLine(value: unknown, max = 160): string {
  const text = sanitizeUserText(value).replace(/\s+/g, " ").trim();
  return truncateMiddle(text, max);
}
