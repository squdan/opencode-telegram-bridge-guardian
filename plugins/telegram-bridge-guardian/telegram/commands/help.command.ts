/*
 * Comando /help, /start y /ayuda.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { t } from "../../shared/i18n/index";
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import { COMMAND_DESCRIPTORS } from "./manifest";

/**
 * Cuándo se ejecuta:
 *  - /help, /start o /ayuda.
 *
 * Efectos:
 *  - Envía la lista de comandos disponibles. No modifica estado.
 */
export class HelpCommand extends BaseTelegramCommand {
  readonly names = ["/help", "/start", "/ayuda"] as const;
  get description(): string {
    return t("cmd.help");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    const lines = [
      `📲 ${t("help.title")}:`,
      ...COMMAND_DESCRIPTORS.map(
        ({ usage, descriptionKey }) => `${usage} — ${t(descriptionKey)}`,
      ),
      "",
      t("help.footer"),
      t("help.support_hint"),
    ];
    await this.reply(context, lines.join("\n"));
  }
}
