/*
 * Orquestador de actualizaciones de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Autoriza la actualización, clasifica el mensaje y delega en el handler
 * registrado. No contiene lógica de negocio de comandos concretos.
 */
import type { PluginServices } from "../kernel/plugin-services";
import type { OutboundMessage } from "../contracts/channel";
import type { TelegramUpdate, TelegramMessage, TelegramCallbackQuery } from "./types";
import { isAuthorizedTelegramUpdate } from "../telegram/authorization";
import { applyTelegramLanguage, resolveLocale } from "../shared/i18n/index";
import { CONFIG } from "../shared/config";
import { runWithLogContext, type LogContext } from "../shared/logger";
import { parseTelegramAction } from "./presentation/actions";
import { PermissionCallbackCommand } from "./commands/permission-callback.command";
import { TelegramCommandBus } from "./command-bus";
import { handleAnalyzeCallback } from "./callbacks/analyze-callback";
import { handleAutoApprovalCallback } from "./callbacks/auto-approval-callback";
import { handleDashboardCallback } from "./callbacks/dashboard-callback";
import { handleFormCallback } from "./callbacks/form-callback";
import { handleLlmCallback } from "./callbacks/llm-callback";
import { handleLanguageCallback } from "./callbacks/language-callback";
import { handleModeCallback } from "./callbacks/mode-callback";
import { handleAuditCallback } from "./callbacks/audit-callback";
import { handleAuditPageCallback } from "./callbacks/audit-page-callback";
import { handleAuditDetailCallback } from "./callbacks/audit-detail-callback";
import { handlePermissionDetailCallback } from "./callbacks/permission-detail-callback";
import { handleRequestCallback } from "./callbacks/request-callback";
import { handleResultCallback } from "./callbacks/result-callback";
import { handleRunStatusCallback } from "./callbacks/run-status-callback";
import { handleSessionSelectCallback } from "./callbacks/session-select-callback";
import type { TelegramCommandRegistry } from "./command-registry";

/**
 * Descarta mensajes que Telegram conservó durante una caída. No se aplica a
 * callbacks: su `message.date` es la fecha de la tarjeta, no la de la pulsación,
 * y filtrarla descartaría pulsaciones legítimas sobre mensajes antiguos.
 */
export function isTelegramMessageFresh(
  message: Pick<TelegramMessage, "date"> | undefined,
  maxAgeSeconds: number,
  nowMs: number = Date.now(),
): boolean {
  if (!message) return true;
  if (!Number.isFinite(maxAgeSeconds) || maxAgeSeconds <= 0) return true;
  const date = message.date;
  if (typeof date !== "number" || !Number.isFinite(date) || date <= 0) return true;
  const ageSeconds = Math.floor(nowMs / 1000) - date;
  return ageSeconds <= maxAgeSeconds;
}

export class TelegramUpdateOrchestrator {
  private readonly permissionCallback = new PermissionCallbackCommand();
  private readonly services: PluginServices;
  private readonly registry: TelegramCommandRegistry;
  private lastPersistedLanguageCode = "";

  constructor(services: PluginServices, registry: TelegramCommandRegistry) {
    this.services = services;
    this.registry = registry;
  }

  /**
   * Contexto de log para una sesión. Si no se puede resolver, el logger usa el
   * fichero de sistema en lugar de mezclar la entrada con otra solicitud.
   */
  private logContextForSession(sessionID: string): LogContext {
    const id = String(sessionID || this.services.activeSessionID || "");
    const state = id ? this.services.sessionStatesByID.get(id) : undefined;
    return { sessionID: id, requestID: state?.logRequestID || "" };
  }

  private logContextForCallback(callback: TelegramCallbackQuery): LogContext {
    const action = parseTelegramAction(String(callback.data || ""));
    let sessionID = "";
    if (
      action.kind === "session" ||
      action.kind === "audit-session" ||
      action.kind === "audit-page"
    ) {
      sessionID = action.sessionID;
    } else if (action.kind === "audit-detail") {
      sessionID = this.services.auditLog?.get?.(action.id)?.sessionID || "";
    } else if (action.kind === "dashboard" && action.sessionID) {
      sessionID = action.sessionID;
    } else if ("token" in action && action.token) {
      const pending = this.services.pendingPermissionCardsByToken.get(action.token);
      if (pending) {
        sessionID = pending.sessionID;
      } else {
        sessionID =
          this.services.startedRequestsByToken.get(action.token)?.sessionID ||
          this.services.finalResultsByToken.get(action.token)?.sessionID ||
          "";
      }
    }
    return this.logContextForSession(sessionID);
  }

  async dispatchTelegramUpdate(update: TelegramUpdate): Promise<void> {
    if (!isAuthorizedTelegramUpdate(update)) {
      this.services.logger.warn(
        "[telegram-notify] Actualización Telegram ignorada: chat/remitente no autorizado.",
      );
      return;
    }

    const incoming = update.message;
    if (incoming && !isTelegramMessageFresh(incoming, CONFIG.MAX_MESSAGE_AGE_SECONDS)) {
      const ageSeconds = Math.max(
        0,
        Math.floor(Date.now() / 1000) - (incoming.date || 0),
      );
      this.services.logger.warn(
        `[telegram-notify] Mensaje ignorado por antigüedad: ${ageSeconds}s (máximo ${CONFIG.MAX_MESSAGE_AGE_SECONDS}s, update ${update.update_id}).`,
      );
      return;
    }

    // El idioma del cliente de Telegram decide entre inglés (por defecto) y
    // castellano. Un cambio explícito por /language o GUARDIAN_LOCALE manda.
    const languageCode = String(
      update.message?.from?.language_code || update.callback_query?.from?.language_code || "",
    ).trim();
    if (languageCode) applyTelegramLanguage(languageCode);
    const normalizedLanguage = languageCode ? resolveLocale(languageCode) : "";
    if (normalizedLanguage && normalizedLanguage !== this.lastPersistedLanguageCode) {
      this.lastPersistedLanguageCode = normalizedLanguage;
      try {
        await this.services.ctx?.storage?.set?.("telegram.languageCode", normalizedLanguage);
      } catch (error) {
        this.services.logger.debug("No se pudo persistir el idioma de Telegram:", error);
      }
    }

    if (update.callback_query) {
      const callback = update.callback_query;
      await runWithLogContext(this.logContextForCallback(callback), () =>
        this.dispatchCallback(callback),
      );
      return;
    }

    const message = update.message;
    if (!message?.text) return;

    const chatType = String(message.chat?.type || "");
    const text = String(message.text);
    if ((chatType === "group" || chatType === "supergroup") && !text.trim().startsWith("/")) {
      this.services.logger.info(
        "[telegram-notify] Texto ignorado en grupo: usa /prompt <texto> para enviar una instrucción.",
      );
      return;
    }

    await runWithLogContext(this.logContextForSession(this.services.activeSessionID), () =>
      this.dispatchText(text, message),
    );
  }

  /**
   * Clasifica los callback_query por prefijo. Los callbacks desconocidos siguen
   * el flujo de permisos para conservar el mensaje de acción caducada.
   */
  private async dispatchCallback(callback: TelegramCallbackQuery): Promise<void> {
    const data = String(callback.data || "");

    if (data.startsWith("form:")) {
      await handleFormCallback(this.services, callback);
      return;
    }

    if (data.startsWith("llm:")) {
      await handleLlmCallback(this.services, callback);
      return;
    }

    if (data.startsWith("langconn:")) {
      await handleLanguageCallback(this.services, callback);
      return;
    }

    if (data.startsWith("lang:")) {
      await handleLanguageCallback(this.services, callback);
      return;
    }

    if (data.startsWith("aa:")) {
      await handleAutoApprovalCallback(this.services, callback);
      return;
    }

    if (data.startsWith("mode:")) {
      await handleModeCallback(this.services, callback);
      return;
    }

    if (data.startsWith("auditp:")) {
      await handleAuditPageCallback(this.services, callback);
      return;
    }

    if (data.startsWith("auditd:")) {
      await handleAuditDetailCallback(this.services, callback);
      return;
    }

    if (data.startsWith("audit:")) {
      await handleAuditCallback(this.services, callback);
      return;
    }

    if (data.startsWith("analyze:")) {
      await handleAnalyzeCallback(this.services, callback);
      return;
    }

    if (
      data.startsWith("permdetail:") ||
      data.startsWith("permcmd:") ||
      data.startsWith("permlocal:") ||
      data.startsWith("permllm:")
    ) {
      await handlePermissionDetailCallback(this.services, callback);
      return;
    }

    if (data.startsWith("dash:") || data.startsWith("aad:") || data.startsWith("sessint")) {
      await handleDashboardCallback(this.services, callback);
      return;
    }

    if (data.startsWith("result:")) {
      await handleResultCallback(this.services, callback);
      return;
    }

    if (data.startsWith("request:")) {
      await handleRequestCallback(this.services, callback);
      return;
    }

    if (data.startsWith("runstatus:")) {
      await handleRunStatusCallback(this.services, callback);
      return;
    }

    if (data.startsWith("sess:")) {
      await handleSessionSelectCallback(this.services, callback);
      return;
    }

    await this.permissionCallback.handle(this.services, callback);
  }

  private async dispatchText(rawText: string, message: TelegramMessage): Promise<void> {
    const text = rawText.trim();
    if (!text) return;
    const [commandToken, ...rest] = text.split(/\s+/);
    const command = (commandToken ?? "").toLowerCase().split("@")[0]!;
    const args = rest.join(" ").trim();
    const bus = this.services.commandBus ?? new TelegramCommandBus(this.services, this.registry);
    await bus.execute(
      {
        text,
        command,
        args,
        messageID: String(message.message_id || ""),
        actor: {
          userID: String(message.from?.id || ""),
          chatID: String(message.chat?.id || ""),
          locale: message.from?.language_code,
        },
        channelData: { message },
      },
      (outbound: OutboundMessage) => this.services.channel.send(outbound),
    );
  }
}
