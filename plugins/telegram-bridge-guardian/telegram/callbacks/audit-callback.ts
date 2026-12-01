/*
 * Callback de la lista de sesiones de /audit.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";

export async function handleAuditCallback(
  services: PluginServices,
  callback: { id: string; data?: string },
): Promise<void> {
  const sessionID = String(callback.data || "").replace(/^audit:/, "").trim();
  if (!sessionID) {
    await services.telegramClient.answerCallback(callback.id, t("status.idle_no_session"));
    return;
  }
  await services.dashboard.sendRequestAudit(sessionID, callback.id);
}
