/*
 * Handler de evento(s): "session.step.failed".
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
 *  - falla un paso del modelo.
 *
 * Efectos:
 *  - Envía un aviso recuperable; la ejecución puede continuar.
 */
export class StepFailedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.step.failed"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, runtimeEvent } = context;

    if (
      CONFIG.NOTIFY_ON_RECOVERABLE_ERRORS &&
      runtimeEvent.type === "step" &&
      runtimeEvent.phase === "failed"
    ) {
      await services.telegramClient.sendMessage(
        `${t("event.step_failed_title")}\n${t("common.session")}: ${sessionID}\n💥 ${services.eventSupport.describeEventError({ message: runtimeEvent.error })}`,
      );
      return;
    }
  }
}
