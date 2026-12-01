/*
 * Comando /use.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { t } from "../../shared/i18n/index";
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import { selectSessionByID } from "../services/session-selection.service";

/**
 * Cuándo se ejecuta:
 *  - /use <sessionID>.
 *
 * Efectos:
 *  - Verifica el ID con OpenCode y lo selecciona como sesión activa.
 */
export class UseSessionCommand extends BaseTelegramCommand {
  readonly names = ["/use"] as const;
  get description(): string {
    return t("cmd.use");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    const { services, args } = context;
    const id = args.split(/\s+/)[0] || "";
    if (!id) {
      await this.reply(context, t("session.use_usage"));
      return;
    }

    const result = await selectSessionByID(services, id);
    if (result.ok) {
      await this.reply(
        context,
        t("session.selected", { title: result.title, id: result.sessionID }),
      );
    } else {
      await this.reply(
        context,
        t("session.select_failed", { id, error: result.error }),
      );
    }
  }
}
