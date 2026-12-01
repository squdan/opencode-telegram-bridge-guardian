/*
 * Handler de evento(s): "session.agent.selected".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import { CONFIG } from "../../shared/config";
import { agentLabel } from "../labels";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";
import { t } from "../../shared/i18n/index";

/**
 * Cuándo se ejecuta:
 *  - OpenCode notifica un cambio de agente/modo.
 *
 * Efectos:
 *  - Actualiza `agentName` y avisa si no es un subagente o si el cambio se pidió desde Telegram.
 */
export class AgentSelectedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.agent.selected"] as const;
  private readonly noticeTimers = new Map<string, ReturnType<typeof setTimeout>>();

  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, staleLifecycle, runtimeEvent } = context;

    if (runtimeEvent.type === "agent.changed") {
      if (!session) return;
      const nextAgent = agentLabel(runtimeEvent.to);
      if (!nextAgent) return;
      const previousAgent = agentLabel(runtimeEvent.from) || session.agentName;
      const changed = Boolean(previousAgent && previousAgent !== nextAgent);
      if (changed) {
        session.lastAgentChange = {
          from: previousAgent,
          to: nextAgent,
          at: Date.now(),
        };
      }
      session.agentName = nextAgent;
      const expected = services.expectedAgentChangesBySessionID.get(sessionID);
      if (
        expected &&
        Date.now() <= expected.expiresAt &&
        expected.agent.toLowerCase() === nextAgent.toLowerCase()
      ) {
        const pendingNotice = this.noticeTimers.get(sessionID);
        if (pendingNotice) {
          clearTimeout(pendingNotice);
          this.noticeTimers.delete(sessionID);
        }
        expected.confirmed = true;
        if (expected.commandResponded && !expected.notified) {
          expected.notified = true;
          await services.telegramClient.sendMessage(
            `${t("mode.changed", { previous: services.formatter.displayAgent(previousAgent) || t("common.unknown"), mode: services.formatter.displayAgent(nextAgent), id: sessionID })}`,
            undefined,
            { disableNotification: true },
          );
        }
        return;
      }
      if (expected && Date.now() > expected.expiresAt)
        services.expectedAgentChangesBySessionID.delete(sessionID);
      if (changed && !staleLifecycle && CONFIG.NOTIFY_ON_AGENT_CHANGE) {
        let subagent = services.sessionTree.isSubagentSession(sessionID);
        if (!subagent && !session.parentID && sessionID !== services.getActiveSessionID()) {
          await services.sessionTree.refreshSessionInfo(sessionID, false, false);
          subagent = services.sessionTree.isSubagentSession(sessionID);
        }
        if (!subagent || sessionID === services.getActiveSessionID()) {
          const previousTimer = this.noticeTimers.get(sessionID);
          if (previousTimer) clearTimeout(previousTimer);
          const timer = setTimeout(() => {
            this.noticeTimers.delete(sessionID);
            const current = services.sessionStatesByID.get(sessionID);
            if (
              !current ||
              services.isShuttingDown ||
              services.abortController.signal.aborted
            )
              return;
            // Si el cambio de modo acompaña al arranque de una solicitud, el
            // dashboard ya muestra el modo efectivo. No se duplica el aviso.
            if (
              current.running ||
              current.executing ||
              current.startNoticeSent ||
              current.pendingInbox.size > 0 ||
              (current.startedAt && Date.now() - current.startedAt < 5000)
            )
              return;
            void services.telegramClient
              .sendMessage(
                `${t("event.agent_changed_opencode_title")}\n${t("common.session")}: ${sessionID}\n${t("event.previous", { value: services.formatter.displayAgent(previousAgent) || t("common.unknown") })}\n${t("event.new", { value: services.formatter.displayAgent(nextAgent) })}`,
                undefined,
                { disableNotification: true },
              )
              .catch((error: unknown) => {
                services.logger.debug(
                  "No se pudo enviar el aviso de cambio de modo:",
                  error,
                );
              });
          }, CONFIG.START_NOTICE_FALLBACK_MS);
          (timer as any).unref?.();
          this.noticeTimers.set(sessionID, timer);
        }
      }
      return;
    }
  }
}
