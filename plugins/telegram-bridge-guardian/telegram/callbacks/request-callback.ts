/*
 * Callback del botón «Mostrar solicitud».
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";
import type { TelegramCallbackQuery } from "../types";

export async function handleRequestCallback(
  services: PluginServices,
  callback: TelegramCallbackQuery,
): Promise<void> {
  const match = String(callback.data || "").match(/^request:([a-f0-9]{16})$/);
  if (!match) {
    await services.telegramClient.answerCallback(callback.id, t("callback.invalid"));
    return;
  }

  const token = match[1]!;
  const request = services.requestTracking.getStartedRequest(token);
  if (!request) {
    await services.telegramClient.answerCallback(
      callback.id,
      t("request.unavailable"),
    );
    return;
  }

  // El aviso de inicio ya intentó capturar el texto (evento o API local). Si
  // sigue vacío, es preferible no mostrar el mensaje de otra solicitud.
  const text = request.text.trim();
  await services.telegramClient.answerCallback(
    callback.id,
    text ? t("request.showing") : t("request.no_text"),
  );
  const title = request.title || services.sessionStatesByID.get(request.sessionID)?.title || "";
  const body = text || t("request.body_missing");
  await services.telegramClient.sendMessage(
    `${t("request.title")}\n` +
      `${t("common.session")}: ${request.sessionID}\n${title ? `📝 ${title}\n` : ""}\n${body}`,
    {
      inline_keyboard: [
        [
          {
            text: t("common.button.status"),
            callback_data: `runstatus:${token}`,
          },
        ],
      ],
    },
  );
}
