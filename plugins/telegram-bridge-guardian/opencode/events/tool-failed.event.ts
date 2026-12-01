/*
 * Handler de evento(s): "session.tool.failed".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import { CONFIG } from "../../shared/config";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";
import { t } from "../../shared/i18n/index";

/**
 * Cuándo se ejecuta:
 *  - falla una herramienta.
 *
 * Efectos:
 *  - Envía un aviso recuperable opt-in; no implica fallo final.
 */
export class ToolFailedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.tool.failed"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, runtimeEvent } = context;

    if (
      CONFIG.NOTIFY_ON_TOOL_FAILURES &&
      runtimeEvent.type === "tool" &&
      runtimeEvent.phase === "failed"
    ) {
      const toolID = runtimeEvent.callID || "herramienta sin ID";
      const toolName = runtimeEvent.name || session?.toolNames.get(toolID) || "";
      if (session && runtimeEvent.callID) session.toolNames.delete(runtimeEvent.callID);
      await services.telegramClient.sendMessage(
        `${t("event.tool_failed_title")}\n${t("common.session")}: ${sessionID}\n${t("event.tool_label", { tool: toolName ? `${toolName} (${toolID})` : toolID })}\n💥 ${services.eventSupport.describeEventError({ message: runtimeEvent.error })}`,
      );
      return;
    }
  }
}
