/*
 * Handler de evento(s): "session.execution.succeeded".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";
import { t } from "../../shared/i18n/index";

/**
 * Cuándo se ejecuta:
 *  - una ejecución termina correctamente.
 *
 * Efectos:
 *  - Marca la sesión como exitosa y programa la evaluación del árbol para el cierre único.
 */
export class ExecutionSucceededEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.execution.succeeded"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, staleLifecycle, runtimeEvent } = context;

    if (runtimeEvent.type === "run.finished" && runtimeEvent.outcome === "succeeded") {
      if (staleLifecycle) return;
      if (!session) {
        await services.telegramClient.sendMessage(
          t("event.no_session_success"),
        );
        return;
      }
      const rootID = await services.sessionTree.findRunRootSessionID(sessionID);
      session.executing = false;
      session.running = false;
      session.status = "idle";
      session.infoBusy = false;
      session.lastOutcome = "succeeded";
      services.sessionTree.clearParentBackgroundReference(sessionID);
      const ownsFinal = services.sessionTree.canSessionEmitFinalNotice(sessionID);
      let run = services.runsByRootSessionID.get(rootID);
      if (!run && ownsFinal) run = services.sessionTree.ensureRunState(sessionID);
      if (run && !run.finalized) {
        run.logRequestID = session.logRequestID || run.logRequestID;
        run.outcomes.set(sessionID, "succeeded");
      }
      if (ownsFinal && !services.sessionTree.isSubagentSession(sessionID)) {
        const finalRun = services.sessionTree.ensureRunState(sessionID);
        finalRun.logRequestID = session.logRequestID || finalRun.logRequestID;
        finalRun.outcomes.set(sessionID, "succeeded");
        services.sessionTree.markRunReadyToFinalize(finalRun, session);
        services.eventSupport.clearStartNoticeTimer(session);
        services.sessionTree.noteTreeActivity(sessionID);
        services.sessionTree.scheduleRunEvaluation(finalRun.rootID, finalRun.generation, 0);
      } else {
        services.sessionTree.noteTreeActivity(sessionID);
        services.sessionTree.scheduleTreeReevaluation(sessionID, 0);
      }
      services.eventSupport.resetStartNoticeForNextRun(session);
      return;
    }
  }
}
