/*
 * Autorización de actualizaciones entrantes de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Se valida el chat y el remitente antes de cualquier despacho. En grupos o
 * chats con username se exige allowlist explícita.
 */
import { TELEGRAM_ALLOWED_USER_IDS, TELEGRAM_CHAT_ID } from "../shared/config";
import type { TelegramUpdate } from "./types";

export function isAuthorizedTelegramUpdateFor(
  update: TelegramUpdate,
  chatID: string,
  allowedUserIDs: ReadonlySet<string>,
): boolean {
  const message = update.message || update.callback_query?.message;
  const senderID = String(update.message?.from?.id ?? update.callback_query?.from?.id ?? "");
  const incomingChatID = String(message?.chat?.id ?? "");
  if (!incomingChatID || incomingChatID !== chatID) return false;
  if (!senderID) return false;
  if (allowedUserIDs.size > 0) return allowedUserIDs.has(senderID);
  return !chatID.startsWith("-") && senderID === chatID;
}

export function isAuthorizedTelegramUpdate(update: TelegramUpdate): boolean {
  return isAuthorizedTelegramUpdateFor(update, TELEGRAM_CHAT_ID, TELEGRAM_ALLOWED_USER_IDS);
}
