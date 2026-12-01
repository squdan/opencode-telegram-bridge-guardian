/*
 * Handler de evento(s): "session.shell.started", "session.shell.ended".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 *
 * Started y ended comparten el tracking; solo cambia la notificación.
 */
import { CONFIG } from "../../shared/config";
import { redactSecrets } from "../../shared/redaction";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";
import { t } from "../../shared/i18n/index";

/**
 * Cuándo se ejecuta:
 *  - un shell empieza o termina.
 *
 * Efectos:
 *  - Trackea shells activos y avisa si las notificaciones de shell están activadas.
 */
export class SessionShellEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.shell.started", "session.shell.ended"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, session, runtimeEvent } = context;

    if (runtimeEvent.type === "shell") {
      const isStart = runtimeEvent.phase === "started";
      const command = runtimeEvent.command || t("event.shell_unknown_command");
      const shellID = runtimeEvent.shellID || `shell:${command}`;
      if (session && sessionID) {
        if (isStart) {
          const shellStatus = runtimeEvent.status;
          if (!shellStatus || shellStatus === "running") {
            session.activeShells.set(shellID, { command, startedAt: Date.now() });
          }
        } else {
          if (!session.activeShells.delete(shellID)) {
            for (const [key, work] of session.activeShells) {
              if (work.command === command) session.activeShells.delete(key);
            }
          }
          for (const [key, work] of session.idleBackground) {
            if (work.kind === "shell" && (key === shellID || work.command === command)) {
              session.idleBackground.delete(key);
            }
          }
        }
        services.sessionTree.scheduleTreeReevaluation(sessionID, 0);
      }
      if (CONFIG.NOTIFY_ON_SHELL_ACTIVITY) {
        const cwd = runtimeEvent.cwd;
        const exitCode = runtimeEvent.exitCode;
        const signal = runtimeEvent.signal;
        const status = runtimeEvent.status;
        await services.telegramClient.sendMessage(
          `${t(isStart ? "event.shell_started_title" : "event.shell_ended_title")}\n${t("common.session")}: ${sessionID}\n${t("event.shell_command", { command: redactSecrets(command) })}` +
            (cwd ? `\n${t("event.shell_cwd", { cwd })}` : "") +
            (!isStart && status ? `\n${t("event.shell_status", { status })}` : "") +
            (!isStart && typeof exitCode === "number" ? `\n${t("event.shell_exit", { code: exitCode })}` : "") +
            (!isStart && signal ? `\n${t("event.shell_signal", { signal })}` : ""),
        );
      }
      return;
    }
  }
}
