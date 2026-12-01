/*
 * Callback del botón «Comprobar estado».
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";
import { truncatePlainText } from "../../shared/text";
import type { TelegramCallbackQuery } from "../types";

export async function handleRunStatusCallback(
  services: PluginServices,
  callback: TelegramCallbackQuery,
): Promise<void> {
  const match = String(callback.data || "").match(/^runstatus:([a-f0-9]{16})$/);
  if (!match) {
    await services.telegramClient.answerCallback(callback.id, t("callback.invalid"));
    return;
  }

  const token = match[1]!;
  const request = services.requestTracking.getStartedRequest(token);
  if (!request) {
    await services.telegramClient.answerCallback(
      callback.id,
      t("runstatus.unavailable"),
    );
    return;
  }

  const status = services.sessionTree.describeRunStatus(request);
  await services.telegramClient.answerCallback(callback.id, truncatePlainText(status.short, 180));
  const decisions = services.decisionAudit?.counts?.(request.sessionID);
  const buttons: Array<Array<{ text: string; callback_data: string }>> = [
    [
      { text: t("runstatus.refresh"), callback_data: `runstatus:${token}` },
      { text: t("common.button.request"), callback_data: `request:${token}` },
    ],
  ];
  const decisionCount = decisions
    ? decisions.manualApproved + decisions.autoApproved + decisions.manualRejected
    : 0;
  if (decisionCount > 0) {
    buttons.push([
      {
        text: `${t("common.button.audit")} (${decisionCount})`,
        callback_data: `dash:auto:${request.sessionID}`,
      },
    ]);
  }
  await services.telegramClient.sendMessage(status.long, {
    inline_keyboard: buttons,
  });
}
