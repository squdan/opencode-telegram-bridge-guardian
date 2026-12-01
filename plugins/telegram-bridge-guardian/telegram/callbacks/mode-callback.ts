/*
 * Callback de los botones Plan/Build de /mode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";
import { buildModeKeyboard, requestModeSwitch } from "../services/mode.service";

export async function handleModeCallback(
  services: PluginServices,
  callback: { id: string; data?: string },
): Promise<void> {
  const target = String(callback.data || "").match(/^mode:(plan|build)$/)?.[1] as
    | "plan"
    | "build"
    | undefined;
  const sessionID = services.getActiveSessionID();
  if (!target || !sessionID) {
    await services.telegramClient.answerCallback(callback.id, t("mode.no_session"));
    await services.telegramClient.sendMessage(t("mode.no_session"));
    return;
  }

  await services.telegramClient.answerCallback(callback.id, t("callback.processing"));
  const result = await requestModeSwitch(services, sessionID, target);
  const keyboard =
    result.kind === "current" || result.kind === "invalid"
      ? buildModeKeyboard(services, result.kind === "current" ? result.current : "", result.agents)
      : "mode" in result
        ? buildModeKeyboard(services, result.mode, [])
        : undefined;

  let text = "";
  switch (result.kind) {
    case "current":
      text = t("mode.current", {
        mode: `${result.currentLabel || t("mode.no_mode")}${
          result.current ? ` (${result.current})` : ""
        }`,
        available: result.available,
        id: result.sessionID,
      });
      break;
    case "invalid":
      text = t("mode.invalid", { mode: result.requested, available: result.available });
      break;
    case "same":
      text = t("mode.same", { id: result.sessionID, mode: result.mode });
      break;
    case "busy":
      text = t("mode.busy", {
        reasons: result.reasons
          .slice(0, 12)
          .map((reason) => `• ${reason}`)
          .join("\n"),
      });
      break;
    case "unavailable":
      text = t("mode.unavailable");
      break;
    case "failed":
      text = t("mode.failed", { mode: result.mode, error: result.error });
      break;
    case "confirmed":
      text = t("mode.changed", {
        previous: result.previousLabel || t("common.unknown"),
        mode: result.modeLabel,
        id: result.sessionID,
      });
      break;
    case "unconfirmed":
      text = t("mode.unconfirmed", { mode: result.modeLabel });
      break;
    case "no_session":
      text = t("mode.no_session");
      break;
  }
  await services.telegramClient.sendMessage(text, keyboard);
}
