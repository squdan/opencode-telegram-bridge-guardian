/*
 * Callback de selección de idioma.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import type { TelegramCallbackQuery } from "../types";
import { setLocale, t } from "../../shared/i18n/index";

async function persistLocale(
  services: PluginServices,
  locale: "es" | "en",
): Promise<void> {
  setLocale(locale, true);
  try {
    await services.ctx.storage?.set?.("telegram.locale", locale);
    await services.ctx.storage?.set?.("telegram.languageCode", locale);
  } catch (error) {
    services.logger.warn("No se pudo persistir el idioma elegido:", error);
  }
}

export async function handleLanguageCallback(
  services: PluginServices,
  callback: TelegramCallbackQuery,
): Promise<void> {
  const data = String(callback.data || "");
  const connection = data.match(/^langconn:(es|en)$/);
  const regular = data.match(/^lang:(es|en)$/);
  const match = connection || regular;
  if (!match) {
    await services.telegramClient.answerCallback(callback.id, t("callback.invalid"));
    return;
  }
  const locale = match[1]! as "es" | "en";
  await persistLocale(services, locale);
  await services.telegramClient.answerCallback(callback.id, t("language.set", { locale }));
  if (!connection) return;

  const text = services.pollingController.connectionNoticeText();
  const markup = services.pollingController.connectionNoticeMarkup();
  const messageID = callback.message?.message_id;
  if (messageID && typeof services.telegramClient.editMessageText === "function") {
    const edited = await services.telegramClient.editMessageText(messageID, text, markup);
    if (edited.ok) return;
  }
  await services.telegramClient.sendMessage(text, markup);
}
