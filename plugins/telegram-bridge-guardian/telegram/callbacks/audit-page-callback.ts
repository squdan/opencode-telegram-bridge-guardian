/*
 * Callback de paginación de la auditoría de una solicitud.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";
import { parseTelegramAction } from "../presentation/actions";

export async function handleAuditPageCallback(
  services: PluginServices,
  callback: { id: string; data?: string },
): Promise<void> {
  const action = parseTelegramAction(String(callback.data || ""));
  if (action.kind !== "audit-page") {
    await services.telegramClient.answerCallback(
      callback.id,
      t("status.idle_no_session"),
    );
    return;
  }
  await services.dashboard.sendRequestAudit(action.sessionID, callback.id, action.offset);
}
