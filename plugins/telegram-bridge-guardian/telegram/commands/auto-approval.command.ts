/*
 * Comando /autoaprobar: activa, desactiva o consulta la autoaprobación LLM.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { t } from "../../shared/i18n/index";
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";

/**
 * Cuándo se ejecuta:
 *  - /autoaprobar, /autoaprobacion, /autoseguridad.
 *
 * Efectos:
 *  - Muestra el estado y botones, o activa/desactiva la funcionalidad.
 */
export class AutoApprovalCommand extends BaseTelegramCommand {
  readonly names = ["/autoaprobar", "/autoaprobacion", "/autoseguridad"] as const;
  get description(): string {
    return t("cmd.autoaprobar");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    const { services, args } = context;
    const action = args.trim().toLowerCase();

    if (!action) {
      await services.autoApproval.sendStatusWithButtons();
      return;
    }

    const message = await services.autoApproval.enableFromCommand(args);
    await this.reply(context, message);
  }
}
