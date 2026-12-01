/*
 * Callbacks de la tarjeta de permiso: detalles, comando y análisis.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";

export async function handlePermissionDetailCallback(
  services: PluginServices,
  callback: { id: string; data?: string },
): Promise<void> {
  const data = String(callback.data || "");
  const command = data.match(/^permcmd:([a-f0-9]{16}):(\d+)$/);
  if (command) {
    await services.permissionManager.sendCommandView(
      command[1]!,
      Number(command[2]!),
      callback.id,
    );
    return;
  }
  const local = data.match(/^permlocal:([a-f0-9]{16}):(\d+)$/);
  if (local) {
    await services.permissionManager.sendLocalAnalysis(
      local[1]!,
      Number(local[2]!),
      callback.id,
    );
    return;
  }
  const llm = data.match(/^permllm:([a-f0-9]{16}):(\d+)$/);
  if (llm) {
    await services.permissionManager.sendLlmAnalysis(llm[1]!, Number(llm[2]!), callback.id);
    return;
  }
  const detail = data.match(/^permdetail:([a-f0-9]{16})$/);
  if (!detail) {
    await services.telegramClient.answerCallback(callback.id, t("callback.invalid"));
    return;
  }
  await services.permissionManager.sendDetails(detail[1]!, callback.id);
}
