/*
 * Callback de selección de modelo LLM.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import type { TelegramCallbackQuery } from "../types";
import { t } from "../../shared/i18n/index";

export async function handleLlmCallback(services: PluginServices, callback: TelegramCallbackQuery): Promise<void> {
  // Formato actual: `llm:id:<código>`. Se mantiene `llm:<índice>` para los
  // botones publicados antes de este cambio.
  const match = String(callback.data || "").match(/^llm:(?:id:(.+)|(\d+))$/);
  if (!match) {
    await services.telegramClient.answerCallback(callback.id, t("callback.model_invalid"));
    return;
  }
  await services.telegramClient.answerCallback(callback.id, t("callback.validating_model"));
  // La validación consulta el catálogo remoto; no debe bloquear los comandos.
  void services.llmAnalysis.handleModelCallback(match[1]! || match[2]!).catch((error: unknown) => {
    services.logger.warn("Error validando el modelo de OpenCode Go:", error);
  });
}
