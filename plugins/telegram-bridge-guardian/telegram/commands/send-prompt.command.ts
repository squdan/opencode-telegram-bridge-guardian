/*
 * Comando /prompt y /p.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { t } from "../../shared/i18n/index";
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import { submitPromptToSession } from "../services/prompt-submission.service";

/**
 * Cuándo se ejecuta:
 *  - /prompt o /p con texto.
 *
 * Efectos:
 *  - Valida formularios/permisos pendientes y envía el prompt a la sesión activa.
 */
export class SendPromptCommand extends BaseTelegramCommand {
  readonly names = ["/prompt", "/p"] as const;
  get description(): string {
    return t("cmd.prompt");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    if (!context.args) {
      await this.reply(context, t("prompt.usage"));
      return;
    }
    await submitPromptToSession(context.services, this.activeSessionID(context), context.args);
  }
}
