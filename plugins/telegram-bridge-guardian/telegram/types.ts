/*
 * Tipos específicos de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export type TelegramUser = {
  id: number;
  is_bot?: boolean;
  username?: string;
  first_name?: string;
  language_code?: string;
};

export type TelegramChat = {
  id: number;
  type: string;
  title?: string;
  username?: string;
};

export type TelegramMessage = {
  message_id: number;
  date?: number;
  text?: string;
  chat?: TelegramChat;
  from?: TelegramUser;
  message_thread_id?: number;
};

export type TelegramCallbackQuery = {
  id: string;
  data?: string;
  from?: TelegramUser;
  message?: TelegramMessage;
};

export type TelegramReplyMarkup = {
  inline_keyboard: Array<Array<{ text: string; callback_data: string }>>;
};

export type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
};

export type TelegramSendOptions = {
  /** Envía el mensaje sin sonido ni notificación push. */
  disableNotification?: boolean;
  /** `HTML` es el modo recomendado: solo hay que escapar `&`, `<` y `>`. */
  parseMode?: "HTML" | "MarkdownV2";
  linkPreview?: boolean;
};

export type TelegramSendResult = {
  ok: boolean;
  messageId: number | null;
};

export type TelegramEditResult = {
  ok: boolean;
  notModified?: boolean;
  /** El mensaje ya no existe o no se puede editar de forma permanente. */
  notFound?: boolean;
};

export type TelegramBotCommand = {
  command: string;
  description: string;
};

export type PollingLock = {
  path: string;
  tokenHash: string;
  heartbeat: ReturnType<typeof setInterval> | null;
};

export type LockFileContent = {
  pid: number;
  hostname: string;
  tokenHash: string;
  startedAt: string;
};
