/*
 * Normalización de listas paginadas de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El runtime ha devuelto históricamente un array, `{ data }`, `{ items }` o
 * `{ data: { items } }`. Centralizar la lectura evita que una ruta nueva se
 * añada en un sitio y se olvide en los demás.
 */

export function toItems(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") return [];
  const object = value as Record<string, any>;
  if (Array.isArray(object.data)) return object.data;
  if (Array.isArray(object.items)) return object.items;
  if (Array.isArray(object.data?.items)) return object.data.items;
  return [];
}
