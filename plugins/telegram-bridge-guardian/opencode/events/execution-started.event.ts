/*
 * Handler de evento(s): "session.execution.started".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import { CONFIG } from "../../shared/config";
import { nextPendingUserRequest, shouldIncludePlanContextForRun } from "../state";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";
import { t } from "../../shared/i18n/index";

/**
 * Cuándo se ejecuta:
 *  - OpenCode inicia una ejecución.
 *
 * Efectos:
 *  - Crea o actualiza el run, resetea métricas y envía el aviso de inicio.
 */
export class ExecutionStartedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.execution.started"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, staleLifecycle, runtimeEvent } = context;

    if (runtimeEvent.type === "run.started") {
      if (staleLifecycle) return;
      if (!session) {
        await services.telegramClient.sendMessage(
          t("event.no_session_start"),
        );
        return;
      }
      services.eventSupport.clearStartNoticeTimer(session);
      const wasRunning = session.running;
      const isContinuation =
        wasRunning && session.startNoticeSent && session.lastOutcome === "";
      services.logger.info(
        `session.execution.started ${sessionID}: continuación=${isContinuation}, ` +
          `running=${wasRunning}, startNoticeSent=${session.startNoticeSent}, ` +
          `lastOutcome=${session.lastOutcome || "sin confirmar"}`,
      );
      const rootID = await services.sessionTree.findRunRootSessionID(sessionID);
      // Respaldo para runtimes que no emiten session.inbox.enqueued: una nueva
      // ejecución raíz no continuada abre un nuevo ámbito de auditoría.
      if (!isContinuation && rootID && sessionID === rootID) {
        services.eventSupport.clearRequestHistory(rootID);
      }
      const finalRootID = services.sessionTree.canSessionEmitFinalNotice(rootID) ? rootID : "";
      const run = finalRootID ? services.sessionTree.ensureRunState(finalRootID) : undefined;
      if (run) {
        run.logRequestID = session.logRequestID;
        if (run.finalPending) {
          run.finalPending = false;
          run.outcomes.clear();
          run.finalModel = "";
          run.finalAgent = "";
          run.finalTitle = "";
        }
        run.outcomes.delete(sessionID);
        run.lastActivityAt = Date.now();
        run.waitAttempted = false;
      }

      session.executing = true;
      session.running = true;
      session.status = "busy";
      session.lastOutcome = "";
      if (!isContinuation) {
        // Antes de sobrescribir la solicitud, conservar el turno que acaba de
        // terminar. Cubre el caso en que el cierre aún no se ha consolidado o
        // el usuario cambia a build justo después del plan.
        const previousResult = (session.lastCompletedText || "").trim();
        if (previousResult && previousResult !== session.lastCompletedTurn?.resultText) {
          session.lastCompletedTurn = {
            requestText: session.runRequestText,
            resultText: previousResult,
            agentName: session.runAgentName || session.agentName,
            modelName: session.modelName,
            completedAt: Date.now(),
          };
        }

        const pendingRequest = nextPendingUserRequest(session);
        const lastIsRecent =
          Boolean(session.lastUserRequestText) &&
          session.lastUserRequestAt > 0 &&
          Date.now() - session.lastUserRequestAt < 5000;
        session.runRequestText =
          (lastIsRecent ? session.lastUserRequestText : "") || pendingRequest?.text || "";
        session.runRequestAt = lastIsRecent
          ? session.lastUserRequestAt
          : pendingRequest?.createdAt || 0;
        session.runAgentName = session.agentName;
        // El contexto del plan solo se envía al run que empieza después de un
        // cambio plan→build y si el turno anterior era realmente plan.
        session.includePlanContextForCurrentRun = shouldIncludePlanContextForRun(session);
        session.startedAt = Date.now();
        session.startNoticeSent = false;
        session.metadataWarningSent = false;
        session.currentText = "";
        session.currentTextChunks.length = 0;
        session.lastCompletedText = "";
        session.lastOfferedResultText = "";
        session.lastProgressText = "";
        session.inputTokens = 0;
        session.outputTokens = 0;
        session.totalCost = 0;
        session.usageKnown = false;
        session.toolNames.clear();
        if (run) {
          run.requestText = session.runRequestText;
          run.requestAgentName = session.runAgentName;
        }
      }

      // Give session.step.started a short opportunity to arrive first. If it
      // does, send the start notification with the actual model and agent.
      // If it does not, send an explicit pending-metadata status, never guess.
      if (!isContinuation)
        session.startNoticeTimer = setTimeout(() => {
          const current = services.sessionStatesByID.get(sessionID);
          if (!current || !current.running || current.startNoticeSent) return;
          const hasModelAndAgent = Boolean(current.modelName && current.agentName);
          void services.eventSupport
            .announceRunStarted(
              sessionID,
              services.sessionTree.isSubagentSession(sessionID)
                ? t("event.subagent_running")
                : hasModelAndAgent
                  ? t("event.starting")
                  : t("event.starting_pending"),
            )
            .catch((error: unknown) => {
              services.logger.error(
                `No se pudo enviar el aviso de inicio de la sesión ${sessionID}:`,
                error,
              );
            });
        }, CONFIG.START_NOTICE_FALLBACK_MS);
      services.sessionTree.noteTreeActivity(sessionID);
      if (run)
        services.sessionTree.scheduleRunEvaluation(
          run.rootID,
          run.generation,
          CONFIG.COMPLETION_WATCHDOG_MS,
        );
      return;
    }
  }
}
