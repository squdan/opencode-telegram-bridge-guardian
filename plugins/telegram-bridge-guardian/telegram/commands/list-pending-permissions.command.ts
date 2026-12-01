/*
 * Comando /pending.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import { t } from "../../shared/i18n/index";

/**
 * Cuándo se ejecuta:
 *  - /pending.
 *
 * Efectos:
 *  - Lista los grupos de permisos pendientes. No modifica permisos.
 */
export class ListPendingPermissionsCommand extends BaseTelegramCommand {
  readonly names = ["/pending"] as const;
  get description(): string {
    return t("cmd.pending");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    await context.services.permissionManager.sendInbox();
  }
}
