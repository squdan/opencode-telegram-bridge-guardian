/*
 * Cliente HTTP de la Bot API y transporte de salida.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Además del envío básico, ofrece edición, fijado y reintentos para fallos
 * transitorios. Las tarjetas críticas (permisos, formularios) usan más
 * intentos para no perderse ante un 5xx o un corte de red.
 */
import { CONFIG, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID } from "../../shared/config";
import { formatRedactionsForDisplay, redactSecrets } from "../../shared/redaction";
import { sanitizeDisplayText } from "../../shared/unicode";
import { firstNumber, firstString } from "../../shared/text";
import { isValidChatId, isValidTelegramToken } from "../validation";
import { sleep } from "../../shared/time";
import { splitTelegramText } from "../text";
import { htmlToPlainText } from "../presentation/render";
import { t } from "../../shared/i18n/index";
import type { PluginServices } from "../../kernel/plugin-services";
import type {
  TelegramBotCommand,
  TelegramEditResult,
  TelegramReplyMarkup,
  TelegramSendOptions,
  TelegramSendResult,
} from "../types";
import { TelegramApiError } from "./errors";

const OUTAGE_COOLDOWN_MS = 5000;
const CALLBACK_ANSWER_MAX_LENGTH = 200;

function truncateCallbackAnswer(text: string): string {
  if (text.length <= CALLBACK_ANSWER_MAX_LENGTH) return text;
  let end = CALLBACK_ANSWER_MAX_LENGTH - 1;
  // No cortar un par sustituto a la mitad.
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return `${text.slice(0, end)}…`;
}

function isParseError(error: unknown): boolean {
  return (
    error instanceof TelegramApiError &&
    /can't parse|can't find end of the entity|unsupported start tag|entity beginning/i.test(
      `${error.description} ${error.message}`,
    )
  );
}

function isNotModified(error: unknown): boolean {
  return /message is not modified/i.test(String((error as { description?: string })?.description || error));
}

/**
 * Fallo permanente de edición: el mensaje desapareció o el chat cambió. Un
 * error de red o un 5xx no debe borrar el `messageID` ni publicar un panel
 * duplicado.
 */
function isPermanentEditFailure(error: unknown): boolean {
  if (!(error instanceof TelegramApiError)) return false;
  if (error.status !== 400 && error.status !== 403 && error.status !== 404) return false;
  return /message to edit not found|message_id_invalid|message can't be edited|chat not found|message to edit is not found/i.test(
    error.description,
  );
}

function isTransient(error: unknown): boolean {
  if (error instanceof TelegramApiError) {
    return error.status === 429 || error.status >= 500;
  }
  const name = (error as { name?: string })?.name || "";
  if (name === "AbortError") return true;
  const message = String((error as { message?: string })?.message || error);
  return /fetch failed|network|ECONN|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up|circuito abierto/i.test(
    message,
  );
}

/** Códigos de red que garantizan que la petición no llegó a enviarse. */
const SAFE_NOT_SENT_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
]);

function networkErrorCode(error: unknown): string {
  const queue: unknown[] = [error];
  const seen = new Set<unknown>();
  while (queue.length) {
    const current = queue.shift();
    if (!current || seen.has(current)) continue;
    seen.add(current);
    if (typeof current !== "object") continue;
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") return code;
    const cause = (current as { cause?: unknown }).cause;
    if (cause) queue.push(cause);
  }
  return "";
}

/**
 * Un `sendMessage` no es idempotente: reintentar un `ECONNRESET` o un timeout
 * puede duplicar la tarjeta si Telegram ya la procesó. Solo se reintenta cuando
 * el error demuestra que la petición no salió. Los métodos de edición y
 * configuración sí pueden reintentarse.
 */
function isSafeToRetry(error: unknown): boolean {
  if (error instanceof TelegramApiError) return true;
  const message = String((error as { message?: string })?.message || error);
  if (/circuito abierto/i.test(message)) return true;
  const code = networkErrorCode(error);
  if (code && SAFE_NOT_SENT_CODES.has(code)) return true;
  if (
    code === "ECONNRESET" &&
    /before secure TLS connection was established/i.test(message)
  ) {
    return true;
  }
  return /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH/i.test(message);
}

export function createTelegramClient(services: PluginServices) {
  // Circuit breaker: durante una caída de red no se encadenan esperas de 35 s
  // por cada mensaje. Pasado el enfriamiento se vuelve a intentar.
  let outageUntil = 0;
  let lastCircuitLogAt = 0;

  const isCircuitOpen = () => Date.now() < outageUntil;

  const Telegram = {
    hasValidCredentials(): boolean {
      return isValidTelegramToken(TELEGRAM_BOT_TOKEN) && isValidChatId(TELEGRAM_CHAT_ID);
    },

    async api<T = unknown>(
      method: string,
      payload: Record<string, unknown> = {},
      retry429 = true,
      externalSignal?: AbortSignal,
    ): Promise<T> {
      if (!Telegram.hasValidCredentials())
        throw new Error("Credenciales Telegram ausentes o con formato no válido");
      if (isCircuitOpen())
        throw new Error("Telegram no disponible temporalmente (circuito abierto)");
      const controller = new AbortController();
      const abortFromPlugin = () => controller.abort();
      if (externalSignal?.aborted) controller.abort();
      else externalSignal?.addEventListener("abort", abortFromPlugin, { once: true });
      const timeout = setTimeout(() => controller.abort(), CONFIG.HTTP_TIMEOUT_MS);
      try {
        let response: Response;
        try {
          response = await fetch(
            `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
              signal: controller.signal,
            },
          );
        } catch (error) {
          // Un abort provocado por el propio plugin no es una caída de red; un
          // timeout sí lo es.
          const abortedByUs =
            (error as { name?: string })?.name === "AbortError" &&
            (services.abortController.signal.aborted || externalSignal?.aborted === true);
          if (!abortedByUs) outageUntil = Date.now() + OUTAGE_COOLDOWN_MS;
          throw error;
        }
        const body = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          result?: unknown;
          description?: string;
          error_code?: number;
          parameters?: { retry_after?: number };
        };
        if (!response.ok || body?.ok !== true) {
          if (response.status >= 500) outageUntil = Date.now() + OUTAGE_COOLDOWN_MS;
          const description = firstString(body?.description, `HTTP ${response.status}`);
          const retryAfter = firstNumber(body?.parameters?.retry_after);
          const errorCode = firstNumber(body?.error_code) ?? response.status;
          if (response.status === 429 && retry429 && retryAfter !== null && retryAfter <= 30) {
            await sleep(Math.max(1, retryAfter) * 1000);
            return (await Telegram.api(method, payload, false, externalSignal)) as T;
          }
          throw new TelegramApiError(method, response.status, description, errorCode, retryAfter);
        }
        outageUntil = 0;
        return body.result as T;
      } finally {
        clearTimeout(timeout);
        externalSignal?.removeEventListener("abort", abortFromPlugin);
      }
    },

    /**
     * Reintenta fallos transitorios. El 429 con `retry_after <= 30` ya se
     * reintenta dentro de `api`; aquí cubrimos 5xx, red y el circuito abierto.
     * `idempotent` debe ser false para `sendMessage`: un envío que pudo llegar
     * a Telegram no se repite a ciegas.
     */
    async apiWithRetry<T>(
      method: string,
      payload: Record<string, unknown>,
      attempts = 3,
      idempotent = true,
    ): Promise<T> {
      let lastError: unknown;
      for (let attempt = 0; attempt < attempts; attempt++) {
        try {
          return (await Telegram.api(method, payload, true, services.abortController.signal)) as T;
        } catch (error) {
          lastError = error;
          if (
            services.isShuttingDown ||
            services.abortController.signal.aborted ||
            attempt === attempts - 1 ||
            !isTransient(error) ||
            (!idempotent && !isSafeToRetry(error))
          ) {
            throw error;
          }
          const circuitOpen = /circuito abierto/i.test(String(error));
          const delay = circuitOpen
            ? OUTAGE_COOLDOWN_MS
            : Math.min(4000, 350 * 2 ** attempt + Math.floor(Math.random() * 150));
          await sleep(delay);
        }
      }
      throw lastError;
    },

    async sendMessageEx(
      text: string,
      replyMarkup?: TelegramReplyMarkup,
      options: TelegramSendOptions & { critical?: boolean } = {},
    ): Promise<TelegramSendResult> {
      if (services.isShuttingDown || services.abortController.signal.aborted)
        return { ok: false, messageId: null };
      if (!Telegram.hasValidCredentials() || !services.isTelegramReady) {
        services.logger.warn(
          "Notificación omitida: bot Telegram no validado o credenciales no válidas.",
        );
        return { ok: false, messageId: null };
      }
      if (isCircuitOpen()) {
        const now = Date.now();
        if (now - lastCircuitLogAt > 10000) {
          lastCircuitLogAt = now;
          services.logger.debug(
            "Notificación omitida: circuito de Telegram abierto por una caída reciente.",
          );
        }
        if (!options.critical) return { ok: false, messageId: null };
      }

      // Los controles bidi/zero-width pueden hacer que una tarjeta de permiso
      // se vea distinta de lo que se va a ejecutar. Se sustituyen por un
      // marcador visible antes de redactar y dividir.
      const cleaned = formatRedactionsForDisplay(redactSecrets(sanitizeDisplayText(text)));
      let parseMode = options.parseMode;
      let body = cleaned;
      if (parseMode === "HTML" && body.length > CONFIG.TELEGRAM_SAFE_MSG_LIMIT) {
        // Dividir HTML por longitud puede romper etiquetas. Los detalles largos
        // se envían en texto plano; las tarjetas compactas no llegan aquí.
        parseMode = undefined;
        body = htmlToPlainText(body);
      }
      const chunks =
        parseMode && body.length > CONFIG.TELEGRAM_SAFE_MSG_LIMIT
          ? [body]
          : splitTelegramText(body, CONFIG.TELEGRAM_SAFE_MSG_LIMIT);
      const attempts = options.critical ? 5 : 2;
      let lastMessageID: number | null = null;
      let success = true;

      for (let index = 0; index < chunks.length; index++) {
        const part = chunks[index];
        const prefix =
          chunks.length > 1
            ? `${t("common.part", { index: index + 1, total: chunks.length })}\n`
            : "";
        const payload: Record<string, unknown> = {
          chat_id: TELEGRAM_CHAT_ID,
          text: prefix + part,
          ...(index === chunks.length - 1 && replyMarkup ? { reply_markup: replyMarkup } : {}),
          link_preview_options: { is_disabled: options.linkPreview !== true },
          ...(parseMode ? { parse_mode: parseMode } : {}),
          ...(options.disableNotification ? { disable_notification: true } : {}),
        };
        try {
          const result = await Telegram.apiWithRetry<{ message_id?: number }>(
            "sendMessage",
            payload,
            attempts,
            false,
          );
          lastMessageID = firstNumber(result?.message_id) ?? lastMessageID;
        } catch (error) {
          if (parseMode === "HTML" && isParseError(error)) {
            try {
              const result = await Telegram.apiWithRetry<{ message_id?: number }>(
                "sendMessage",
                {
                  chat_id: TELEGRAM_CHAT_ID,
                  text: prefix + htmlToPlainText(part ?? ""),
                  ...(index === chunks.length - 1 && replyMarkup
                    ? { reply_markup: replyMarkup }
                    : {}),
                  link_preview_options: { is_disabled: true },
                  ...(options.disableNotification ? { disable_notification: true } : {}),
                },
                attempts,
                false,
              );
              lastMessageID = firstNumber(result?.message_id) ?? lastMessageID;
              continue;
            } catch (fallbackError) {
              success = false;
              services.logger.error("No se pudo enviar mensaje a Telegram:", fallbackError);
              break;
            }
          }
          success = false;
          services.logger.error("No se pudo enviar mensaje a Telegram:", error);
          if (isCircuitOpen()) break;
        }
      }
      return { ok: success, messageId: lastMessageID };
    },

    async sendMessage(
      text: string,
      replyMarkup?: TelegramReplyMarkup,
      options: TelegramSendOptions = {},
    ): Promise<boolean> {
      const result = await Telegram.sendMessageEx(text, replyMarkup, options);
      return result.ok;
    },

    async editMessageText(
      messageID: number,
      text: string,
      replyMarkup?: TelegramReplyMarkup,
      options: TelegramSendOptions = {},
    ): Promise<TelegramEditResult> {
      if (!messageID || services.isShuttingDown || services.abortController.signal.aborted)
        return { ok: false };
      const cleaned = formatRedactionsForDisplay(redactSecrets(sanitizeDisplayText(text)));
      let parseMode = options.parseMode;
      let body = cleaned;
      if (parseMode === "HTML" && body.length > CONFIG.TELEGRAM_SAFE_MSG_LIMIT) {
        parseMode = undefined;
        body = htmlToPlainText(body);
      }
      const payload: Record<string, unknown> = {
        chat_id: TELEGRAM_CHAT_ID,
        message_id: messageID,
        text: body,
        link_preview_options: { is_disabled: options.linkPreview !== true },
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
        ...(parseMode ? { parse_mode: parseMode } : {}),
      };
      try {
        await Telegram.apiWithRetry("editMessageText", payload, 3);
        return { ok: true };
      } catch (error) {
        if (isNotModified(error)) return { ok: true, notModified: true };
        if (isPermanentEditFailure(error)) {
          return { ok: false, notFound: true };
        }
        if (parseMode === "HTML" && isParseError(error)) {
          try {
            await Telegram.apiWithRetry(
              "editMessageText",
              {
                ...payload,
                text: htmlToPlainText(body),
                parse_mode: undefined,
              },
              2,
            );
            return { ok: true };
          } catch (fallbackError) {
            services.logger.warn("No se pudo editar el mensaje de Telegram:", fallbackError);
            return { ok: false };
          }
        }
        services.logger.warn("No se pudo editar el mensaje de Telegram:", error);
        return { ok: false };
      }
    },

    async editMessageReplyMarkup(
      messageID: number,
      replyMarkup?: TelegramReplyMarkup,
    ): Promise<TelegramEditResult> {
      if (!messageID) return { ok: false };
      try {
        await Telegram.apiWithRetry(
          "editMessageReplyMarkup",
          {
            chat_id: TELEGRAM_CHAT_ID,
            message_id: messageID,
            ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
          },
          2,
        );
        return { ok: true };
      } catch (error) {
        if (isNotModified(error)) return { ok: true, notModified: true };
        services.logger.warn("No se pudo actualizar el teclado del mensaje:", error);
        return { ok: false };
      }
    },

    async pinChatMessage(messageID: number, disableNotification = true): Promise<boolean> {
      if (!messageID || !CONFIG.DASHBOARD_PIN) return false;
      try {
        await Telegram.apiWithRetry(
          "pinChatMessage",
          {
            chat_id: TELEGRAM_CHAT_ID,
            message_id: messageID,
            disable_notification: disableNotification,
          },
          2,
        );
        return true;
      } catch (error) {
        services.logger.warn("No se pudo fijar el panel de estado:", error);
        return false;
      }
    },

    async unpinChatMessage(messageID?: number): Promise<boolean> {
      try {
        await Telegram.apiWithRetry(
          "unpinChatMessage",
          {
            chat_id: TELEGRAM_CHAT_ID,
            ...(messageID ? { message_id: messageID } : {}),
          },
          2,
        );
        return true;
      } catch (error) {
        services.logger.warn("No se pudo desfijar el panel de estado:", error);
        return false;
      }
    },

    async setMyCommands(
      commands: readonly TelegramBotCommand[],
      languageCode?: string,
    ): Promise<boolean> {
      if (!commands.length) return false;
      try {
        await Telegram.apiWithRetry(
          "setMyCommands",
          {
            commands: commands.map(({ command, description }) => ({ command, description })),
            ...(languageCode ? { language_code: languageCode } : {}),
          },
          2,
        );
        return true;
      } catch (error) {
        services.logger.warn("No se pudo publicar el menú de comandos:", error);
        return false;
      }
    },

    async setChatMenuButton(button: { type: "commands" }): Promise<boolean> {
      try {
        await Telegram.apiWithRetry(
          "setChatMenuButton",
          { menu_button: button },
          2,
        );
        return true;
      } catch (error) {
        services.logger.warn("No se pudo configurar el botón de menú:", error);
        return false;
      }
    },

    async sendChatAction(action: "typing" | "upload_document" | "choose_sticker"): Promise<void> {
      try {
        await Telegram.api(
          "sendChatAction",
          { chat_id: TELEGRAM_CHAT_ID, action },
          true,
          services.abortController.signal,
        );
      } catch (error) {
        services.logger.debug("No se pudo enviar la acción de chat:", error);
      }
    },

    async answerCallback(callbackQueryID: string, text: string): Promise<void> {
      try {
        const clean = sanitizeDisplayText(text);
        const answer = truncateCallbackAnswer(clean);
        if (answer.length < clean.length) {
          services.logger.warn(
            `[telegram-notify] Texto de answerCallback truncado de ${clean.length} a ${answer.length} caracteres.`,
          );
        }
        await Telegram.api(
          "answerCallbackQuery",
          {
            callback_query_id: callbackQueryID,
            text: answer,
            show_alert: false,
          },
          true,
          services.abortController.signal,
        );
      } catch (error) {
        services.logger.warn("[telegram-notify] No se pudo confirmar callback de Telegram:", error);
      }
    },

    async validateBot(): Promise<boolean> {
      try {
        const me = await Telegram.api<{ username?: string; id?: number }>(
          "getMe",
          {},
          true,
          services.abortController.signal,
        );
        services.logger.info(
          `[telegram-notify] Telegram conectado como @${me?.username || me?.id || "bot"}`,
        );
        return true;
      } catch (error) {
        services.logger.error("[telegram-notify] No se pudo validar el bot de Telegram:", error);
        return false;
      }
    },
  };

  return Telegram;
}
