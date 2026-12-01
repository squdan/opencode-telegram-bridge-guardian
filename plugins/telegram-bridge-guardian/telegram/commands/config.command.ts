/*
 * Comando /config: muestra la configuración efectiva del plugin.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import { t } from "../../shared/i18n/index";

export class ConfigCommand extends BaseTelegramCommand {
  readonly names = ["/config", "/configuracion", "/configuración"] as const;
  get description(): string {
    return t("cmd.config");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    await this.reply(context, context.services.formatter.configStatusText());
  }
}
