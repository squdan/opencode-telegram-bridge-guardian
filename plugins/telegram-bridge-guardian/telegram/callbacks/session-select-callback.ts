/*
 * Callback de los botones de /sessions.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";
import { selectSessionByID } from "../services/session-selection.service";
import type { TelegramCallbackQuery } from "../types";

export async function handleSessionSelectCallback(
  services: PluginServices,
  callback: TelegramCallbackQuery,
): Promise<void> {
  const match = String(callback.data || "").match(/^sess:([^:\s]+)$/);
  if (!match) {
    await services.telegramClient.answerCallback(callback.id, t("session.invalid"));
    return;
  }

  const id = match[1]!;
  await services.telegramClient.answerCallback(callback.id, t("session.selecting"));
  const result = await selectSessionByID(services, id);
  if (result.ok) {
    await services.telegramClient.sendMessage(
      t("session.selected", { title: result.title, id: result.sessionID }),
    );
  } else {
    await services.telegramClient.sendMessage(
      t("session.select_failed", { id, error: result.error }),
    );
  }
}
