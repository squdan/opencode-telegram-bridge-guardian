/*
 * Callback de formularios interactivos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";
import type { TelegramCallbackQuery } from "../types";

export async function handleFormCallback(services: PluginServices, callback: TelegramCallbackQuery): Promise<void> {
  await services.telegramClient.answerCallback(callback.id, t("form.processing"));
  await services.formInteractions.handleCallback(String(callback.data || ""));
}
