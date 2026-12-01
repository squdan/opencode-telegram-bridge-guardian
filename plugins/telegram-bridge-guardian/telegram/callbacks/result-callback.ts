/*
 * Callback del botón «Mostrar resultado».
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";
import type { TelegramCallbackQuery } from "../types";

export async function handleResultCallback(
  services: PluginServices,
  callback: TelegramCallbackQuery,
): Promise<void> {
  const match = String(callback.data || "").match(/^result:([a-f0-9]{16})$/);
  if (!match) {
    await services.telegramClient.answerCallback(callback.id, t("callback.invalid"));
    return;
  }

  const result = services.finalResultsByToken.get(match[1]!);
  if (!result || result.expiresAt <= Date.now()) {
    if (result) services.finalResultsByToken.delete(match[1]!);
    await services.telegramClient.answerCallback(
      callback.id,
      t("result.unavailable"),
    );
    return;
  }

  await services.telegramClient.answerCallback(callback.id, t("callback.showing_result"));
  const title = result.title ? `📝 ${result.title}\n` : "";
  await services.telegramClient.sendMessage(
    `${t("result.title")}\n${t("common.session")}: ${result.sessionID}\n${title}\n${result.text}`,
  );
}
