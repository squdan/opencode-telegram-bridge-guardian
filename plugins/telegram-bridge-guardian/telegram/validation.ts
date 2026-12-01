/*
 * Validación de credenciales y datos de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export function isPlaceholder(value: string): boolean {
  return !value || /^(x+|y+|changeme|your[_-].*|replace[_-].*)$/i.test(value);
}

export function isValidTelegramToken(token: string): boolean {
  // La validación real se hace con getMe; esto evita valores de ejemplo.
  return /^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(token) && !isPlaceholder(token);
}

export function isValidChatId(chatId: string): boolean {
  return /^-?\d{5,}$/.test(chatId);
}
