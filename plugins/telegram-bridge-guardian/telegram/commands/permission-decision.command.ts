/*
 * Comandos /approve, /always y /reject.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Comparten el mismo flujo: validar el token y delegar la decisión en el
 * gestor de permisos. Solo cambia el valor de `decision`.
 */
import { t } from "../../shared/i18n/index";
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import type { PermissionDecision } from "../../opencode/types";

const DECISION_BY_COMMAND: Record<string, PermissionDecision> = {
  "/approve": "once",
  "/always": "always",
  "/reject": "reject",
};

/**
 * Cuándo se ejecuta:
 *  - /approve, /always o /reject con un token.
 *
 * Efectos:
 *  - Envía la decisión al gestor de permisos para el grupo indicado.
 */
export class PermissionDecisionCommand extends BaseTelegramCommand {
  readonly names = ["/approve", "/always", "/reject"] as const;
  get description(): string {
    return t("cmd.approve");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    const { services, command, args } = context;
    const token = args.split(/\s+/)[0] || "";
    if (!token || !services.pendingPermissionCardsByToken.has(token)) {
      await this.reply(context, t("permission.invalid_id"));
      return;
    }
    await services.permissionManager.submitPermissionDecision(token, DECISION_BY_COMMAND[command]!);
  }
}
