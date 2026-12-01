/*
 * Texto libre enviado a la sesión activa.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * En grupos el orquestador ignora el texto libre; este handler solo se usa en
 * chats privados o cuando el mensaje ya superó la autorización.
 */
import { t } from "../../shared/i18n/index";
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import { submitPromptToSession } from "../services/prompt-submission.service";

/**
 * Cuándo se ejecuta:
 *  - texto libre en chat privado que no es un comando.
 *
 * Efectos:
 *  - Envía el texto como prompt a la sesión activa. En grupos se ignora.
 */
export class FreeTextPromptCommand extends BaseTelegramCommand {
  readonly names = [] as const;
  get description(): string {
    return t("cmd.prompt");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    await submitPromptToSession(context.services, this.activeSessionID(context), context.text);
  }
}
