/*
 * Utilidades de texto y normalización de valores compartidas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export function asObject(value: unknown): Record<string, any> {
  return value && typeof value === "object" ? (value as Record<string, any>) : {};
}

export function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim() && value !== "[object Object]") {
      return value.trim();
    }
  }
  return "";
}

// Para deltas de texto del modelo no se debe usar firstString: los fragmentos
// que contienen únicamente espacios o saltos de línea son contenido válido.
export function firstText(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.length > 0 && value !== "[object Object]") {
      return value;
    }
  }
  return "";
}

export function firstNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  }
  return null;
}

// Códigos de salida y señales pueden ser negativos; no reutilizamos firstNumber.
export function firstFiniteNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

export function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength)}… [truncado]`;
}

/** Trunca sin romper pares sustitutos; útil para etiquetas de botones. */
export function truncatePlainText(value: string, maxLength: number): string {
  const chars = Array.from(value);
  if (chars.length <= maxLength) return value;
  return `${chars.slice(0, maxLength).join("")}…`;
}
