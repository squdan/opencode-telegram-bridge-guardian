/*
 * Callback de los botones de permisos de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Formato del callback: `perm:<token>:<once|always|reject>`.
 */
import type { PermissionDecision } from "../../opencode/types";
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";
import type { TelegramCallbackQuery } from "../types";

/**
 * Cuándo se ejecuta:
 *  - un callback_query con formato perm:<token>:<decision>.
 *
 * Efectos:
 *  - Valida el token y envía la decisión del botón al gestor de permisos.
 */
export class PermissionCallbackCommand {
  async handle(services: PluginServices, callback: TelegramCallbackQuery): Promise<void> {
    const data = String(callback.data || "");
    const match = data.match(/^perm:([a-f0-9]{16}):(once|always|reject)$/);
    if (!match) {
      await services.telegramClient.answerCallback(callback.id, t("permission.callback_unknown"));
      return;
    }

    const [, token = "", decision] = match;
    if (!services.pendingPermissionCardsByToken.has(token)) {
      await services.telegramClient.answerCallback(
        callback.id,
        t("permission.not_pending"),
      );
      return;
    }

    await services.telegramClient.answerCallback(callback.id, t("permission.sending_decision"));
    await services.permissionManager.submitPermissionDecision(
      token,
      decision as PermissionDecision,
    );
  }
}
