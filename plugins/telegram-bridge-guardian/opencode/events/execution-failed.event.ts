/*
 * Handler de evento(s): "session.execution.failed".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import { CONFIG } from "../../shared/config";
import { t } from "../../shared/i18n/index";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - una ejecución termina con error.
 *
 * Efectos:
 *  - Marca la sesión como fallida, cierra el run y envía el error final.
 */
export class ExecutionFailedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.execution.failed"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, staleLifecycle, runtimeEvent } = context;

    if (runtimeEvent.type === "run.finished" && runtimeEvent.outcome === "failed") {
      if (staleLifecycle) return;
      const detail =
        runtimeEvent.text || t("run.error_lost_event");
      const terminalCard = (sessionIDValue: string, detail: string) =>
        services.notifications.runTerminal({
          context: {
            project: session?.projectLabel || services.projectName,
            branch: session?.branchName || services.currentGitBranch,
            model: session?.modelName || t("common.unknown"),
            agent: services.displayAgent(session?.agentName || "") || t("common.unknown"),
          },
          sessionID: sessionIDValue,
          kind: "error",
          detail,
          durationMs: session?.startedAt ? Date.now() - session.startedAt : undefined,
        });
      if (!session) {
        if (CONFIG.NOTIFY_ON_ERROR) {
          const card = terminalCard(sessionID || "", detail);
          await services.channel.send(card);
        }
        return;
      }
      const rootID = await services.sessionTree.findRunRootSessionID(sessionID);
      session.executing = false;
      session.running = false;
      session.status = "idle";
      session.infoBusy = false;
      session.lastOutcome = "failed";
      services.sessionTree.clearParentBackgroundReference(sessionID);
      const ownsFinal = services.sessionTree.canSessionEmitFinalNotice(sessionID);
      let run = services.runsByRootSessionID.get(rootID);
      if (!run && ownsFinal) run = services.sessionTree.ensureRunState(sessionID);
      if (run && !run.finalized) {
        run.logRequestID = session.logRequestID || run.logRequestID;
        run.outcomes.set(sessionID, "failed");
      }
      if (ownsFinal) {
        const finalRun = services.sessionTree.ensureRunState(sessionID);
        finalRun.logRequestID = session.logRequestID || finalRun.logRequestID;
        finalRun.finalPending = false;
        finalRun.finalized = true;
        finalRun.terminalNotified = true;
        finalRun.completedAt = Date.now();
        if (finalRun.timer) {
          clearTimeout(finalRun.timer);
          finalRun.timer = null;
        }
        void Promise.resolve(
          services.dashboard?.finalizeRequest?.(finalRun.rootID, finalRun.startedAt),
        ).catch((error: unknown) => {
          services.logger.debug("No se pudo cerrar el panel de la solicitud:", error);
        });
        services.eventSupport.clearStartNoticeTimer(session);
        if (CONFIG.NOTIFY_ON_ERROR) {
          const card = terminalCard(sessionID, detail);
          await services.channel.send(card);
        }
        await services.sessionTree.flushPermissionReport(
          finalRun,
          "failed",
          services.sessionTree.collectTreeSessionIDs(finalRun.rootID),
        );
      } else {
        services.sessionTree.noteTreeActivity(sessionID);
        services.sessionTree.scheduleTreeReevaluation(sessionID, 0);
      }
      services.eventSupport.resetStartNoticeForNextRun(session);
      return;
    }
  }
}
