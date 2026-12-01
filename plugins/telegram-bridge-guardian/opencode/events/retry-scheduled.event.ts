/*
 * Handler de evento(s): "session.retry.scheduled".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import { CONFIG } from "../../shared/config";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";
import { t } from "../../shared/i18n/index";

/**
 * Cuándo se ejecuta:
 *  - OpenCode programa un reintento.
 *
 * Efectos:
 *  - Marca la sesión en `retry` y envía un aviso recuperable.
 */
export class RetryScheduledEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.retry.scheduled"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, runtimeEvent } = context;

    if (CONFIG.NOTIFY_ON_RECOVERABLE_ERRORS && runtimeEvent.type === "retry") {
      if (session) {
        session.status = "retry";
        session.executing = true;
        session.running = true;
      }
      const attempt =
        typeof runtimeEvent.attempt === "number" && Number.isFinite(runtimeEvent.attempt)
          ? String(runtimeEvent.attempt)
          : "?";
      await services.telegramClient.sendMessage(
        `${t("event.retry_title")}\n${t("common.session")}: ${sessionID}\n${t("event.retry_attempt", { attempt })}\n💥 ${services.eventSupport.describeEventError({ message: runtimeEvent.error })}`,
      );
      return;
    }
  }
}
