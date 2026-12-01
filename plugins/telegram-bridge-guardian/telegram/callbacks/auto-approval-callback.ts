/*
 * Callback de activación/desactivación de la autoaprobación LLM.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import type { TelegramCallbackQuery } from "../types";
import { t } from "../../shared/i18n/index";

export async function handleAutoApprovalCallback(
  services: PluginServices,
  callback: TelegramCallbackQuery,
): Promise<void> {
  const match = String(callback.data || "").match(
    /^aa:(on|on-medium|on-wide|off):([a-f0-9]{12})$/,
  );
  if (!match) {
    await services.telegramClient.answerCallback(callback.id, t("callback.confirm_invalid"));
    return;
  }

  const action = match[1]! as "on" | "on-medium" | "on-wide" | "off";
  await services.telegramClient.answerCallback(
    callback.id,
    action === "off" ? t("callback.auto_off") : t("callback.auto_on"),
  );
  await services.autoApproval.handleCallback(action, match[2]!);
}
