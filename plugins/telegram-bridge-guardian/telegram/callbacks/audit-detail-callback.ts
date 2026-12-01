/*
 * Callback de detalle de una decisión de auditoría.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";
import { parseTelegramAction } from "../presentation/actions";

export async function handleAuditDetailCallback(
  services: PluginServices,
  callback: { id: string; data?: string },
): Promise<void> {
  const action = parseTelegramAction(String(callback.data || ""));
  if (action.kind !== "audit-detail") {
    await services.telegramClient.answerCallback(
      callback.id,
      t("audit.detail_not_found"),
    );
    return;
  }
  await services.dashboard.sendRequestAuditDetail(action.id, callback.id);
}
