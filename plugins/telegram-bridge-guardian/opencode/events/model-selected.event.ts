/*
 * Handler de evento(s): "session.model.selected".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import { CONFIG } from "../../shared/config";
import { modelLabel } from "../labels";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";
import { t } from "../../shared/i18n/index";

/**
 * Cuándo se ejecuta:
 *  - OpenCode notifica un cambio de modelo.
 *
 * Efectos:
 *  - Actualiza `modelName` y avisa si no es un subagente o si el cambio se pidió desde Telegram.
 */
export class ModelSelectedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.model.selected"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, staleLifecycle, runtimeEvent } = context;

    if (runtimeEvent.type === "model.changed") {
      if (!session) return;
      const nextModel = modelLabel(runtimeEvent.model);
      if (!nextModel) return;
      const previousModel = modelLabel(runtimeEvent.previous) || session.modelName;
      const changed = Boolean(previousModel && previousModel !== nextModel);
      session.modelName = nextModel;
      if (changed && !staleLifecycle && CONFIG.NOTIFY_ON_MODEL_CHANGE) {
        let subagent = services.sessionTree.isSubagentSession(sessionID);
        if (!subagent && !session.parentID && sessionID !== services.getActiveSessionID()) {
          await services.sessionTree.refreshSessionInfo(sessionID, false, false);
          subagent = services.sessionTree.isSubagentSession(sessionID);
        }
        if (!subagent || sessionID === services.getActiveSessionID()) {
          await services.telegramClient.sendMessage(
            `${t("event.model_changed_title")}\n${t("common.session")}: ${sessionID}\n${t("event.previous", { value: previousModel })}\n${t("event.new", { value: nextModel })}`,
            undefined,
            { disableNotification: true },
          );
        }
      }
      return;
    }
  }
}
