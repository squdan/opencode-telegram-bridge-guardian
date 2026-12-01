/*
 * Menú de comandos de Telegram localizado.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import type { TelegramBotCommand } from "../types";
import { getLocale, t, type Locale } from "../../shared/i18n/index";
import { COMMAND_DESCRIPTORS } from "../commands/manifest";

/** Derivado del manifiesto: no hay una segunda lista que mantener. */
export const MENU_COMMANDS = COMMAND_DESCRIPTORS.map(({ command, descriptionKey }) => ({
  command,
  key: descriptionKey,
}));

export function commandsFor(locale: Locale): TelegramBotCommand[] {
  return MENU_COMMANDS.map(({ command, key }) => ({
    command,
    description: t(key, undefined, locale).slice(0, 256),
  }));
}

export async function publishCommandMenu(services: PluginServices): Promise<void> {
  // La lista por defecto sigue el idioma activo; Telegram elige `es` o `en`
  // para los clientes que tengan una lista específica.
  await services.telegramClient.setMyCommands(commandsFor(getLocale()));
  await services.telegramClient.setMyCommands(commandsFor("en"), "en");
  await services.telegramClient.setMyCommands(commandsFor("es"), "es");
  if (typeof services.telegramClient.setChatMenuButton === "function") {
    await services.telegramClient.setChatMenuButton({ type: "commands" });
  }
  services.logger.debug("Menú de comandos publicado en inglés y castellano.");
}
