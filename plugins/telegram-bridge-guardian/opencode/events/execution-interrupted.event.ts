/*
 * Handler de evento(s): "session.execution.interrupted".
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
 *  - una ejecución se interrumpe.
 *
 * Efectos:
 *  - Marca la sesión como interrumpida, cierra el run y avisa salvo que `/interrupt` ya lo haya hecho.
 */
export class ExecutionInterruptedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.execution.interrupted"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, staleLifecycle, runtimeEvent } = context;

    if (runtimeEvent.type === "run.finished" && runtimeEvent.outcome === "interrupted") {
      if (staleLifecycle) return;
      const terminalCard = (sessionIDValue: string, detail?: string) =>
        services.notifications.runTerminal({
          context: {
            project: session?.projectLabel || services.projectName,
            branch: session?.branchName || services.currentGitBranch,
            model: session?.modelName || t("common.unknown"),
            agent: services.displayAgent(session?.agentName || "") || t("common.unknown"),
          },
          sessionID: sessionIDValue,
          kind: "interrupted",
          detail,
          durationMs: session?.startedAt ? Date.now() - session.startedAt : undefined,
        });
      if (!session) {
        if (CONFIG.NOTIFY_ON_INTERRUPT) {
          const card = terminalCard(sessionID || "");
          await services.channel.send(card);
        }
        return;
      }
      const rootID = await services.sessionTree.findRunRootSessionID(sessionID);
      session.executing = false;
      session.running = false;
      session.status = "idle";
      session.infoBusy = false;
      session.lastOutcome = "interrupted";
      services.sessionTree.clearParentBackgroundReference(sessionID);
      const ownsFinal = services.sessionTree.canSessionEmitFinalNotice(sessionID);
      let run = services.runsByRootSessionID.get(rootID);
      if (!run && ownsFinal) run = services.sessionTree.ensureRunState(sessionID);
      if (run && !run.finalized) {
        run.logRequestID = session.logRequestID || run.logRequestID;
        run.outcomes.set(sessionID, "interrupted");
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
        const suppressUntil =
          services.interruptNoticeSuppressionUntilBySessionID.get(sessionID) || 0;
        const suppressNotice = suppressUntil >= Date.now();
        if (suppressUntil) services.interruptNoticeSuppressionUntilBySessionID.delete(sessionID);
        if (CONFIG.NOTIFY_ON_INTERRUPT && !suppressNotice) {
          const reason = runtimeEvent.reason || "";
          const reasonLabel: Record<string, string> = {
            user: t("run.reason.user"),
            shutdown: t("run.reason.shutdown"),
            superseded: t("run.reason.superseded"),
            inactivity: t("run.reason.inactivity"),
          };
          const card = terminalCard(sessionID, reason ? reasonLabel[reason] || reason : undefined);
          await services.channel.send(card);
        }
        await services.sessionTree.flushPermissionReport(
          finalRun,
          "interrupted",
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
