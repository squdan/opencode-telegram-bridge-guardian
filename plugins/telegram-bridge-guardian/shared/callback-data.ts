/*
 * Construcción centralizada de `callback_data` de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Telegram limita cada `callback_data` a 64 bytes. Este módulo no conoce
 * presentación ni dominio: solo compone prefijos y valida el tamaño para que
 * ningún adaptador publique un botón que Telegram rechazará.
 */

export const CALLBACK_DATA_MAX_BYTES = 64;

export function fitsCallbackData(data: string): boolean {
  return Buffer.byteLength(data, "utf8") <= CALLBACK_DATA_MAX_BYTES;
}

export function callbackData(...parts: Array<string | number>): string {
  const data = parts.map((part) => String(part)).join(":");
  return fitsCallbackData(data) ? data : "";
}
