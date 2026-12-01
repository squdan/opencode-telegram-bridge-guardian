/*
 * Comando desconocido.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import { t } from "../../shared/i18n/index";

/**
 * Cuándo se ejecuta:
 *  - un comando que empieza por / y no está registrado.
 *
 * Efectos:
 *  - Responde con una indicación de usar /help.
 */
export class UnknownCommand extends BaseTelegramCommand {
  readonly names = [] as const;
  readonly description = "Responde a un comando no reconocido";

  async execute(context: TelegramCommandContext): Promise<void> {
    await this.reply(context, t("unknown.command", { command: context.command }));
  }
}
