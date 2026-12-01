/*
 * Comando /interrupt.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { t } from "../../shared/i18n/index";
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import { redactSecrets } from "../../shared/redaction";

/**
 * Cuándo se ejecuta:
 *  - /interrupt.
 *
 * Efectos:
 *  - Solicita interrumpir la sesión activa y actualiza el estado local si OpenCode lo confirma.
 */
export class InterruptSessionCommand extends BaseTelegramCommand {
  readonly names = ["/interrupt"] as const;
  get description(): string {
    return t("cmd.interrupt");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    const { services } = context;
    const sessionID = this.activeSessionID(context);
    if (!sessionID) {
      await this.reply(context, t("interrupt.no_session"));
      return;
    }

    try {
      // El Server Plugin API vigente documenta `resume: false`.
      const result = await services.ctx.session.interrupt({ sessionID, resume: false });
      if (result?.interrupted === true) {
        const state = services.sessionStatesByID.get(sessionID);
        if (state) {
          services.eventSupport.clearStartNoticeTimer(state);
          state.running = false;
          state.executing = false;
          state.status = "idle";
          state.lastOutcome = "interrupted";
        }

        const rootID = await services.sessionTree.findRunRootSessionID(sessionID);
        const run = services.runsByRootSessionID.get(rootID);
        if (run && !run.finalized) {
          run.outcomes.set(sessionID, "interrupted");
          if (services.sessionTree.canSessionEmitFinalNotice(sessionID)) {
            run.finalPending = false;
            run.finalized = true;
            run.terminalNotified = true;
            run.completedAt = Date.now();
            if (run.timer) {
              clearTimeout(run.timer);
              run.timer = null;
            }
          } else {
            services.sessionTree.scheduleTreeReevaluation(sessionID, 0);
          }
        }

        // El comando ya confirma la interrupción. Si el evento llega justo
        // después, se evita un segundo mensaje para el mismo hecho.
        services.interruptNoticeSuppressionUntilBySessionID.set(sessionID, Date.now() + 15000);
        await this.reply(
          context,
          t("interrupt.confirmed", { id: sessionID }),
        );
      } else if (result?.interrupted === false) {
        await this.reply(context, t("interrupt.none", { id: sessionID }));
      } else {
        await this.reply(context, t("interrupt.unconfirmed", { id: sessionID }));
      }
    } catch (error) {
      await this.reply(
        context,
        t("interrupt.failed", { id: sessionID, error: redactSecrets(String(error)) }),
      );
    }
  }
}
