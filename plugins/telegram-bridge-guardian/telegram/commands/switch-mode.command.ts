/*
 * Comando /mode y /modo.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Solo permite plan y build. Rechaza el cambio si el árbol tiene trabajo
 * activo, permisos o formularios pendientes. La tarjeta ofrece botones para
 * cambiar al modo contrario sin escribir el comando.
 */
import { t } from "../../shared/i18n/index";
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import { buildModeKeyboard, requestModeSwitch } from "../services/mode.service";

/**
 * Cuándo se ejecuta:
 *  - /mode o /modo.
 *
 * Efectos:
 *  - Consulta o cambia el agente plan/build si el árbol no tiene trabajo activo.
 */
export class SwitchModeCommand extends BaseTelegramCommand {
  readonly names = ["/mode", "/modo"] as const;
  get description(): string {
    return t("cmd.mode");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    const { services, args } = context;
    const sessionID = this.activeSessionID(context);
    if (!sessionID) {
      await this.reply(context, t("mode.no_session"));
      return;
    }

    const result = await requestModeSwitch(services, sessionID, args);
    switch (result.kind) {
      case "current":
        await this.reply(
          context,
          t("mode.current", {
            mode: `${result.currentLabel || t("mode.no_mode")}${
              result.current ? ` (${result.current})` : ""
            }`,
            available: result.available,
            id: result.sessionID,
          }),
          buildModeKeyboard(services, result.current, result.agents),
        );
        return;
      case "invalid":
        await this.reply(
          context,
          t("mode.invalid", { mode: result.requested, available: result.available }),
          buildModeKeyboard(services, "", result.agents),
        );
        return;
      case "same":
        await this.reply(
          context,
          t("mode.same", { id: result.sessionID, mode: result.mode }),
          buildModeKeyboard(services, result.mode, []),
        );
        return;
      case "busy":
        await this.reply(
          context,
          t("mode.busy", {
            reasons: result.reasons
              .slice(0, 12)
              .map((reason) => `• ${reason}`)
              .join("\n"),
          }),
        );
        return;
      case "unavailable":
        await this.reply(context, t("mode.unavailable"));
        return;
      case "failed":
        await this.reply(
          context,
          t("mode.failed", { mode: result.mode, error: result.error }),
        );
        return;
      case "confirmed":
        await this.reply(
          context,
          t("mode.changed", {
            previous: result.previousLabel || t("common.unknown"),
            mode: result.modeLabel,
            id: result.sessionID,
          }),
          buildModeKeyboard(services, result.mode, []),
        );
        return;
      case "unconfirmed":
        await this.reply(
          context,
          t("mode.unconfirmed", { mode: result.modeLabel }),
          buildModeKeyboard(services, result.mode, []),
        );
        return;
      case "no_session":
        await this.reply(context, t("mode.no_session"));
        return;
    }
  }
}
