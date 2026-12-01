/*
 * Normalización de versiones del runtime.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export function normalizeVersion(value: string): string {
  const match = value.match(/(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/);
  if (match?.[1]) return match[1];
  return value.trim().split(/\s+/).slice(0, 3).join(" ").slice(0, 40);
}
