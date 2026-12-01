/*
 * Callback del botón «Analizar solicitud».
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";
import type { TelegramCallbackQuery } from "../types";

export async function handleAnalyzeCallback(
  services: PluginServices,
  callback: TelegramCallbackQuery,
): Promise<void> {
  const match = String(callback.data || "").match(/^analyze:([a-f0-9]{16})$/);
  if (!match) {
    await services.telegramClient.answerCallback(callback.id, t("callback.invalid"));
    return;
  }
  await services.telegramClient.answerCallback(callback.id, t("callback.analyzing"));
  // No bloquear el bucle de polling durante la llamada al LLM (hasta 60 s).
  void services.llmAnalysis.analyzePermission(match[1]!).catch((error: unknown) => {
    services.logger.warn("Error analizando la solicitud de permiso:", error);
  });
}
