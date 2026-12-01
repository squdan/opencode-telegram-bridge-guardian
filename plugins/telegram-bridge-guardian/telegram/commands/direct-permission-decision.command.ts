/*
 * Decisión directa por texto: sí/no/siempre.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Solo se interpreta como decisión si hay exactamente un grupo de permisos
 * pendiente. Con cero o varios grupos nunca se adivina.
 */
import type { PermissionDecision } from "../../opencode/types";
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";

/**
 * Cuándo se ejecuta:
 *  - texto sí/no/siempre cuando hay exactamente un grupo de permisos pendiente.
 *
 * Efectos:
 *  - Envía la decisión; con cero o varios grupos no adivina.
 */
export class DirectPermissionDecisionCommand {
  async handle(
    services: PluginServices,
    text: string,
    decision: PermissionDecision,
  ): Promise<void> {
    if (
      services.pendingFormTitleBySessionID.size > 0 ||
      services.unroutedFormTitlesByFormID.size > 0
    ) {
      await services.telegramClient.sendMessage(
        t("direct.form_pending", { text }),
      );
      return;
    }

    if (services.pendingPermissionCardsByToken.size === 1) {
      const only = [...services.pendingPermissionCardsByToken.values()][0]!;
      await services.permissionManager.submitPermissionDecision(only.token, decision);
      return;
    }
    if (services.pendingPermissionCardsByToken.size > 1) {
      await services.telegramClient.sendMessage(t("direct.multiple"));
      return;
    }
    await services.telegramClient.sendMessage(t("direct.none"));
  }
}
