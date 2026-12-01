/*
 * Handler de evento(s): "session.compaction.failed".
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
 *  - falla la compactación de contexto.
 *
 * Efectos:
 *  - Envía un aviso recuperable; no cierra la ejecución.
 */
export class CompactionFailedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.compaction.failed"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, runtimeEvent } = context;

    if (
      CONFIG.NOTIFY_ON_RECOVERABLE_ERRORS &&
      runtimeEvent.type === "compaction" &&
      runtimeEvent.phase === "failed"
    ) {
      await services.telegramClient.sendMessage(
        `${t("event.compaction_failed_title")}\n${t("common.session")}: ${sessionID}\n💥 ${services.eventSupport.describeEventError({ message: runtimeEvent.error })}`,
      );
      return;
    }
  }
}
