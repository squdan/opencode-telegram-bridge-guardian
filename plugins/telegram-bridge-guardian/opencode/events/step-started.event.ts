/*
 * Handler de evento(s): "session.step.started".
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
 *  - empieza un paso del modelo.
 *
 * Efectos:
 *  - Actualiza modelo/agente, marca la sesión como ocupada y envía el aviso de inicio.
 */
export class StepStartedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.step.started"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, runtimeEvent } = context;

    if (runtimeEvent.type === "step" && runtimeEvent.phase === "started") {
      if (!session) {
        await services.telegramClient.sendMessage(
          t("event.no_session_step"),
        );
        return;
      }

      const isSubagent = services.sessionTree.isSubagentSession(sessionID);
      const notifySubagentStart =
        !isSubagent || CONFIG.NOTIFY_ON_SUBAGENT_START;

      // Un paso nuevo invalida un éxito anterior de esa misma sesión. Si el
      // evento de éxito se perdió, la siguiente ventana de quietud o el
      // watchdog consultarán el outcome real antes de cerrar el árbol.
      // Un desenlace terminal previo también indica que este paso inicia otro
      // ciclo: si execution.started se perdió, hay que permitir su aviso.
      if (session.lastOutcome !== "") {
        session.lastOutcome = "";
        session.startNoticeSent = false;
        services.eventSupport.clearStartNoticeTimer(session);
      }
      session.executing = true;
      session.running = true;
      session.status = "busy";

      const previousModel = session.modelName;
      const previousAgent = session.agentName;
      const applied = services.eventSupport.applyStepMetadata(session, {
        model: runtimeEvent.model,
        agent: runtimeEvent.agent,
      });

      if (!applied.model || !applied.agent) {
        const missing = [!applied.model ? "modelo" : "", !applied.agent ? "agente" : ""]
          .filter(Boolean)
          .join(" y ");
        services.logger.warn(
          `[telegram-notify] session.step.started (${sessionID}) no incluyó ${missing}. ` +
            `Campos disponibles: ${Object.keys(runtimeEvent).join(", ") || "ninguno"}`,
        );
        if (!session.metadataWarningSent) {
          session.metadataWarningSent = true;
          if (notifySubagentStart && CONFIG.NOTIFY_ON_METADATA_WARNINGS)
            await services.telegramClient.sendMessage(
              `${services.formatter.header(t("event.metadata_incomplete_title"), sessionID)}\n\n` +
                t("event.metadata_incomplete_body", {
                  missing,
                  fields: Object.keys(runtimeEvent).join(", ") || t("common.none"),
                }),
            );
        }
      } else if (session.metadataWarningSent && (!previousModel || !previousAgent)) {
        session.metadataWarningSent = false;
        if (notifySubagentStart && CONFIG.NOTIFY_ON_METADATA_WARNINGS)
          await services.telegramClient.sendMessage(
            `${services.formatter.header(t("event.metadata_detected_title"), sessionID)}\n🆔 ${sessionID}`,
          );
      }

      if (session.running && !session.startNoticeSent) {
        await services.eventSupport.announceRunStarted(
          sessionID,
          services.sessionTree.isSubagentSession(sessionID)
            ? t("event.subagent_running")
            : t("event.starting"),
        );
      } else if (
        session.running &&
        session.startNoticeSent &&
        ((!previousModel && applied.model) || (!previousAgent && applied.agent))
      ) {
        // If the fallback timer already announced the start, send one honest
        // correction once the actual invocation metadata arrives.
        if (notifySubagentStart && CONFIG.NOTIFY_ON_METADATA_WARNINGS)
          await services.telegramClient.sendMessage(
            `${services.formatter.header(t("event.metadata_updated_title"), sessionID)}\n🆔 ${sessionID}`,
          );
      }
      services.sessionTree.scheduleTreeReevaluation(sessionID, 0);
      return;
    }
  }
}
