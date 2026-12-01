/*
 * Webhook, offset, long polling y bootstrap de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { createHash } from "node:crypto";
import { CONFIG, TELEGRAM_BOT_TOKEN } from "../../shared/config";
import {
  applyTelegramLanguage,
  getLocale,
  isManualLocale,
  t,
} from "../../shared/i18n/index";
import { firstString } from "../../shared/text";
import { sleep } from "../../shared/time";
import type { PluginServices } from "../../kernel/plugin-services";
import type { TelegramReplyMarkup, TelegramUpdate } from "../types";
import { actionData } from "../presentation/actions";
import { isTelegramConflict } from "./errors";

export function createPollingController(services: PluginServices) {
  // El offset se guarda por bot. Los update_id son propios de cada token: si se
  // rota el token, un offset antiguo podría ser mayor que todos los del bot
  // nuevo y Telegram descartaría los updates para siempre.
  const OFFSET_STORAGE_PREFIX = "telegram.lastUpdateID";
  let offsetPersistChain: Promise<void> = Promise.resolve();

  function offsetStorageKey(): string {
    if (!TELEGRAM_BOT_TOKEN) return `${OFFSET_STORAGE_PREFIX}.sin-token`;
    const tokenHash = createHash("sha256").update(TELEGRAM_BOT_TOKEN).digest("hex").slice(0, 16);
    return `${OFFSET_STORAGE_PREFIX}.${tokenHash}`;
  }

  async function persistOffsetNow(updateID: number): Promise<void> {
    try {
      await services.ctx.storage?.set?.(offsetStorageKey(), updateID);
    } catch (error) {
      services.logger.error("No se pudo persistir el offset de Telegram:", error);
    }
  }

  function queueOffsetPersist(updateID: number): void {
    // Serializa las escrituras sin bloquear el bucle de polling. Se vacía al
    // detener el plugin con flushOffsetPersistence().
    const key = offsetStorageKey();
    offsetPersistChain = offsetPersistChain
      .then(async () => {
        await services.ctx.storage?.set?.(key, updateID);
      })
      .catch((error) => {
        services.logger.error("No se pudo persistir el offset de Telegram:", error);
      });
  }

  async function flushOffsetPersistence(): Promise<void> {
    try {
      await offsetPersistChain;
    } catch {
      /* queueOffsetPersist ya registra los errores */
    }
  }

  /**
   * Elimina un webhook antes de usar long polling. No se descartan updates
   * pendientes (`drop_pending_updates: false`): si el operador cambió de
   * webhook a polling, los mensajes legítimos que ya estaban en cola deben
   * seguir siendo evaluados por la comprobación de offset.
   */
  async function ensureNoWebhook(): Promise<boolean> {
    if (!CONFIG.DELETE_WEBHOOK_ON_START) {
      services.webhookManagementStatus = "gestión desactivada";
      return true;
    }
    try {
      const info: any = await services.telegramClient.api(
        "getWebhookInfo",
        {},
        true,
        services.abortController.signal,
      );
      const url = firstString(info?.url);
      if (!url) {
        services.webhookManagementStatus = "sin webhook";
        return true;
      }
      services.logger.warn(
        `[telegram-notify] Webhook activo (${url}); se elimina para poder usar long polling.`,
      );
      await services.telegramClient.api(
        "deleteWebhook",
        { drop_pending_updates: false },
        true,
        services.abortController.signal,
      );
      services.webhookManagementStatus = "eliminado al arrancar";
      return true;
    } catch (error) {
      services.webhookManagementStatus = "error al comprobar/eliminar";
      services.logger.error(
        "[telegram-notify] No se pudo comprobar o eliminar el webhook de Telegram:",
        error,
      );
      return false;
    }
  }

  // -------------------------------------------------------------------------
  // 4.2. OFFSET, LONG POLLING Y BOOTSTRAP
  // -------------------------------------------------------------------------
  // Reglas de oro del polling:
  //   - No se llama a getUpdates sin un offset seguro.
  //   - Solo hay un poller por bot: lock de proceso + tratamiento de 409.
  //   - Un 409 no se reintenta en bucle rápido ni se notifica cada minuto.
  //   - Tras un conflicto se reajusta el offset al último update para no
  //     reprocesar comandos que ya atendió la otra instancia.
  // -------------------------------------------------------------------------

  async function initializeTelegramOffset(): Promise<boolean> {
    try {
      const stored = await services.ctx.storage?.get?.(offsetStorageKey());
      if (typeof stored === "number" && Number.isFinite(stored) && stored >= 0) {
        services.lastProcessedTelegramUpdateID = stored;
        return true;
      }
    } catch (error) {
      services.logger.warn("No se pudo recuperar el offset persistido:", error);
    }

    // Primera ejecución sin offset persistido para este token: descartamos
    // mensajes anteriores al arranque para que un 'sí' antiguo no apruebe una
    // petición nueva. No se reutiliza el offset de un token anterior.
    try {
      const newest: any = await services.telegramClient.api(
        "getUpdates",
        {
          offset: -1,
          limit: 1,
          timeout: 0,
          allowed_updates: ["message", "callback_query"],
        },
        true,
        services.abortController.signal,
      );
      if (Array.isArray(newest) && newest.length)
        services.lastProcessedTelegramUpdateID = Number(newest[newest.length - 1].update_id) || 0;
      if (services.lastProcessedTelegramUpdateID) {
        await persistOffsetNow(services.lastProcessedTelegramUpdateID);
      }
      return true;
    } catch (error) {
      if (!isTelegramConflict(error)) {
        services.logger.warn("No se pudo inicializar el offset Telegram:", error);
      }
      return false;
    }
  }

  /**
   * Descarta la cola anterior y fija el offset en el último update conocido.
   * Se usa al recuperar el control tras un 409 o tras esperar a otra
   * instancia: esas actualizaciones pudieron ser procesadas por el otro
   * poller y repetirlas podría duplicar decisiones de permisos.
   */
  async function resetTelegramOffsetToLatest(): Promise<boolean> {
    try {
      const newest: any = await services.telegramClient.api(
        "getUpdates",
        {
          offset: -1,
          limit: 1,
          timeout: 0,
          allowed_updates: ["message", "callback_query"],
        },
        true,
        services.abortController.signal,
      );
      if (Array.isArray(newest) && newest.length) {
        services.lastProcessedTelegramUpdateID = Number(newest[newest.length - 1].update_id) || 0;
        await persistOffsetNow(services.lastProcessedTelegramUpdateID);
      }
      return true;
    } catch (error) {
      if (!isTelegramConflict(error)) {
        services.logger.warn("No se pudo reajustar el offset de Telegram:", error);
      }
      return false;
    }
  }

  async function pollingLoop(): Promise<void> {
    if (services.hasPollingStarted) return;
    if (
      !CONFIG.ENABLE_TWO_WAY_CHAT ||
      !services.telegramClient.hasValidCredentials() ||
      services.isShuttingDown
    ) {
      services.telegramPollingState = "desactivado";
      return;
    }
    services.hasPollingStarted = true;

    // Fase 1: adquirir el lock y un offset seguro. Si hay otra instancia,
    // no se llama a getUpdates: se espera y se reintenta sin ruido.
    let offsetReady = false;
    let waitedForLock = false;
    let lockNoticeSent = false;
    let offsetNoticeSent = false;
    while (!services.isShuttingDown && !services.abortController.signal.aborted) {
      const lock = services.pollingLockManager.acquire();
      if (!lock.acquired) {
        services.telegramPollingState = "en espera de otra instancia";
        waitedForLock = true;
        if (!lockNoticeSent) {
          lockNoticeSent = true;
          const waitText =
            t("polling.lock_wait", { reason: lock.reason });
          services.logger.warn(`[telegram-notify] ${waitText}`);
          if (CONFIG.NOTIFY_ON_CONNECT) void services.telegramClient.sendMessage(waitText);
        }
        // Se reintenta el lock con más frecuencia que un conflicto 409: si la
        // instancia anterior termina, la nueva debe tomar el control pronto.
        // No se vuelve a avisar por Telegram en cada intento.
        await sleep(Math.min(CONFIG.CONFLICT_RETRY_MS, CONFIG.LOCK_RETRY_MS), services.abortController.signal);
        continue;
      }
      lockNoticeSent = false;
      services.telegramPollingState = "iniciando";
      offsetReady = waitedForLock
        ? await resetTelegramOffsetToLatest()
        : await initializeTelegramOffset();
      if (offsetReady) break;
      services.telegramPollingState = "sin offset seguro";
      services.pollingLockManager.release();
      if (!offsetNoticeSent) {
        offsetNoticeSent = true;
        if (CONFIG.REPORT_INTERNAL_ERRORS) {
          void services.telegramClient.sendMessage(
            t("polling.offset_failed"),
          );
        }
      }
      await sleep(CONFIG.CONFLICT_RETRY_MS, services.abortController.signal);
    }

    if (!offsetReady || services.isShuttingDown || services.abortController.signal.aborted) {
      services.telegramPollingState = "inactivo";
      services.hasPollingStarted = false;
      services.pollingLockManager.release();
      return;
    }

    let backoffMs = 1000;

    while (!services.isShuttingDown && !services.abortController.signal.aborted) {
      try {
        const updates: TelegramUpdate[] = await services.telegramClient.api(
          "getUpdates",
          {
            offset: services.lastProcessedTelegramUpdateID + 1,
            limit: 100,
            timeout: CONFIG.POLLING_TIMEOUT_SECONDS,
            allowed_updates: ["message", "callback_query"],
          },
          true,
          services.abortController.signal,
        );
        backoffMs = 1000;
        services.telegramPollingState = "activo";
        services.hasNotifiedPollingConflict = false;
        if (!Array.isArray(updates)) continue;
        for (const update of updates) {
          if (services.isShuttingDown || services.abortController.signal.aborted) break;
          try {
            await services.telegramUpdates.dispatchTelegramUpdate(update);
          } catch (error) {
            services.logger.error("[telegram-notify] Error procesando update de Telegram:", error);
            await services.telegramClient.sendMessage(
              t("polling.update_error", { error: String(error) }),
            );
          } finally {
            if (typeof update.update_id === "number") {
              services.lastProcessedTelegramUpdateID = Math.max(
                services.lastProcessedTelegramUpdateID,
                update.update_id,
              );
              queueOffsetPersist(services.lastProcessedTelegramUpdateID);
            }
          }
        }
      } catch (error) {
        if (services.isShuttingDown || services.abortController.signal.aborted) break;

        if (isTelegramConflict(error)) {
          services.telegramPollingState = "conflicto";
          if (!services.hasNotifiedPollingConflict) {
            services.hasNotifiedPollingConflict = true;
            services.logger.error(
              "[telegram-notify] Conflicto de long polling (HTTP 409): otra instancia o un webhook está usando el bot.",
              error,
            );
            if (CONFIG.REPORT_INTERNAL_ERRORS) {
              await services.telegramClient.sendMessage(
                t("polling.conflict", { seconds: Math.round(CONFIG.CONFLICT_RETRY_MS / 1000) }),
              );
            }
          }
          // Espera larga: no se martillea la API. Al despertar se comprueba
          // de nuevo el webhook y se reajusta el offset antes de volver a
          // procesar, para no repetir comandos.
          await sleep(CONFIG.CONFLICT_RETRY_MS, services.abortController.signal);
          if (services.isShuttingDown || services.abortController.signal.aborted) break;
          await ensureNoWebhook();
          const reset = await resetTelegramOffsetToLatest();
          services.telegramPollingState = reset ? "iniciando" : "conflicto";
          continue;
        }

        const now = Date.now();
        if (now - services.lastTelegramErrorNoticeAt > 60000) {
          services.logger.error("[telegram-notify] Error de polling Telegram:", error);
          services.lastTelegramErrorNoticeAt = now;
          await services.telegramClient.sendMessage(
            t("polling.unavailable", { error: String(error) }),
          );
        }
        await sleep(backoffMs, services.abortController.signal);
        backoffMs = Math.min(backoffMs * 2, 30000);
      }
    }

    services.telegramPollingState = "inactivo";
    services.hasPollingStarted = false;
    await flushOffsetPersistence();
    services.pollingLockManager.release();
  }

  /**
   * Resuelve el idioma antes de enviar mensajes de arranque. El idioma manual
   * (`GUARDIAN_LOCALE` o una elección guardada) manda; si no existe, se usa el
   * último `language_code` visto o se consulta el último update sin consumirlo.
   */
  async function resolveStartupLocale(): Promise<void> {
    if (isManualLocale()) return;
    try {
      const stored = await services.ctx.storage?.get?.("telegram.languageCode");
      if (stored) {
        applyTelegramLanguage(String(stored));
        return;
      }
    } catch (error) {
      services.logger.debug("No se pudo recuperar el idioma de Telegram:", error);
    }

    // Sin chat bidireccional no se consulta getUpdates: otra instancia podría
    // ser la única consumidora legítima del bot.
    if (!CONFIG.ENABLE_TWO_WAY_CHAT) return;

    // La consulta puntual se hace con el lock de polling para no interferir con
    // otra instancia. Si el lock está ocupado, se conserva el idioma actual.
    const lock = services.pollingLockManager.acquire();
    if (!lock.acquired) return;
    try {
      const newest: any = await services.telegramClient.api(
        "getUpdates",
        {
          offset: -1,
          limit: 1,
          timeout: 0,
          allowed_updates: ["message", "callback_query"],
        },
        true,
        services.abortController.signal,
      );
      const last = Array.isArray(newest) ? newest[newest.length - 1] : undefined;
      const languageCode = firstString(
        last?.message?.from?.language_code,
        last?.callback_query?.from?.language_code,
      );
      if (languageCode) {
        const resolved = applyTelegramLanguage(languageCode);
        await services.ctx.storage?.set?.("telegram.languageCode", resolved);
      }
    } catch (error) {
      if (!isTelegramConflict(error)) {
        services.logger.debug("No se pudo detectar el idioma de Telegram al arrancar:", error);
      }
    } finally {
      services.pollingLockManager.release();
    }
  }

  function connectionNoticeMarkup(): TelegramReplyMarkup {
    const target = getLocale() === "es" ? "en" : "es";
    return {
      inline_keyboard: [
        [
          {
            text: t(target === "es" ? "language.button.es" : "language.button.en", undefined, target),
            callback_data: actionData.languageConnection(target),
          },
        ],
      ],
    };
  }

  function connectionNoticeText(): string {
    const connectionTitle = services.isEventStreamRegistered
      ? `🟢 ${t("connection.title")}`
      : t("connection.stream_unavailable");
    const activeSessionID = services.getActiveSessionID();
    const activeTitle =
      services.knownRootSessions.get(activeSessionID)?.title ||
      services.sessionStatesByID.get(activeSessionID)?.title ||
      "";
    const activeSessionLine = activeSessionID
      ? t("connection.session", { session: activeTitle || activeSessionID })
      : t("connection.session_none");
    const autoApprovalStatus = services.autoApproval?.statusLabel?.() || t("common.none");
    const pollingWarning =
      CONFIG.ENABLE_TWO_WAY_CHAT &&
      (/error/i.test(services.webhookManagementStatus) ||
        ["en espera de otra instancia", "conflicto", "sin offset seguro"].includes(
          services.telegramPollingState,
        ))
        ? t("connection.polling_warning")
        : "";
    return [
      connectionTitle,
      t("connection.version", { version: services.formatter.versionLabel() }),
      t("connection.workspace", { path: services.workspaceRoot }),
      activeSessionLine,
      t("status.autoapproval", { state: autoApprovalStatus }),
      CONFIG.ENABLE_TWO_WAY_CHAT
        ? t("connection.chat_on", { state: services.telegramPollingState })
        : t("connection.chat_off"),
      pollingWarning,
      t("connection.help_hint"),
    ]
      .filter(Boolean)
      .join("\n");
  }

  async function sendConnectionNotice(): Promise<void> {
    if (!CONFIG.NOTIFY_ON_CONNECT) return;
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (services.isShuttingDown) return;
      const sent = await services.telegramClient.sendMessage(
        connectionNoticeText(),
        connectionNoticeMarkup(),
      );
      if (sent) {
        void Promise.resolve(services.dashboard?.refresh?.(true)).catch((error: unknown) => {
          services.logger.debug("No se pudo publicar el panel inicial:", error);
        });
        return;
      }
      services.logger.warn(`[telegram-notify] Intento ${attempt}/3 de enviar el aviso de conexión falló.`);
      await sleep(2000 * attempt, services.abortController.signal);
    }
    services.logger.error(
      "[telegram-notify] No se pudo enviar el aviso de conexión. Telegram sigue validado y el chat permanecerá activo cuando la red se recupere.",
    );
  }

  async function bootstrapTelegram(options: {
    onLocaleReady?: () => Promise<void>;
  } = {}): Promise<void> {
    services.telegramBootstrapFailedPermanently = false;
    if (!services.telegramClient.hasValidCredentials()) {
      services.telegramBootstrapFailedPermanently = true;
      services.telegramPollingState = "desactivado";
      services.logger.error(
        "[telegram-notify] TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID ausentes o no válidos. Notificaciones y chat Telegram desactivados.",
      );
      return;
    }
    if (!CONFIG.ENABLE_TWO_WAY_CHAT) {
      services.webhookManagementStatus = "no gestionado (chat desactivado)";
    }

    // Los fallos de red son transitorios: se reintenta con backoff acotado en
    // lugar de desactivar Telegram para siempre tras los primeros intentos.
    let attempt = 0;
    while (
      !services.isShuttingDown &&
      !services.abortController.signal.aborted &&
      !services.isTelegramReady
    ) {
      attempt += 1;
      services.isTelegramReady = await services.telegramClient.validateBot();
      if (services.isTelegramReady && CONFIG.ENABLE_TWO_WAY_CHAT) {
        const webhookReady = await ensureNoWebhook();
        if (!webhookReady) services.isTelegramReady = false;
      }
      if (services.isTelegramReady) break;
      if (attempt === 3) {
        services.logger.warn(
          "[telegram-notify] Telegram aún no está disponible; se seguirá reintentando en segundo plano.",
        );
      }
      await sleep(Math.min(CONFIG.BOOTSTRAP_RETRY_MAX_MS, 3000 * attempt), services.abortController.signal);
    }

    if (services.isShuttingDown || services.abortController.signal.aborted) return;
    if (!services.isTelegramReady) {
      services.telegramBootstrapFailedPermanently = true;
      services.logger.error(
        "[telegram-notify] No se pudo validar el bot. Revisa el token y la red; el plugin permanece cargado sin Telegram.",
      );
      return;
    }

    services.telegramBootstrapFailedPermanently = false;
    await resolveStartupLocale();
    await options.onLocaleReady?.();
    services.telegramPollingState = CONFIG.ENABLE_TWO_WAY_CHAT ? "iniciando" : "desactivado";
    if (CONFIG.ENABLE_TWO_WAY_CHAT) void pollingLoop();
    // Se espera al aviso de conexión para que la oferta de autoaprobación que
    // se envía después (al validar el modelo) llegue en un orden comprensible.
    await sendConnectionNotice();
  }

  return {
    ensureNoWebhook,
    initializeTelegramOffset,
    resetTelegramOffsetToLatest,
    flushOffsetPersistence,
    pollingLoop,
    resolveStartupLocale,
    connectionNoticeText,
    connectionNoticeMarkup,
    sendConnectionNotice,
    bootstrapTelegram,
  };
}
