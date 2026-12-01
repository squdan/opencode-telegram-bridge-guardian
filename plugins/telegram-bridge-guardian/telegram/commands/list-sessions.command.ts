/*
 * Comando /sessions.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import { CONFIG } from "../../shared/config";
import { t } from "../../shared/i18n/index";
import { truncatePlainText } from "../../shared/text";
import { listRecentRootSessions } from "../../opencode/services/session-catalog.service";

function sessionBadge(
  services: TelegramCommandContext["services"],
  sessionID: string,
): string {
  const pendingPermission = [...services.pendingPermissionCardsByToken.values()].some(
    (pending) => pending.sessionID === sessionID,
  );
  if (pendingPermission) return t("sessions.badge.permission");
  if (services.pendingFormTitleBySessionID.has(sessionID)) return t("sessions.badge.form");
  const state = services.sessionStatesByID.get(sessionID);
  if (state?.executing || state?.running || state?.status === "busy" || state?.status === "retry") {
    return t("sessions.badge.running");
  }
  switch (state?.lastOutcome) {
    case "failed":
      return t("sessions.badge.error");
    case "interrupted":
      return t("sessions.badge.interrupted");
    case "succeeded":
      return t("sessions.badge.done");
    default:
      return t("sessions.badge.idle");
  }
}

export class ListSessionsCommand extends BaseTelegramCommand {
  readonly names = ["/sessions"] as const;
  get description(): string {
    return t("cmd.sessions");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    const { services } = context;
    try {
      const sessions = await listRecentRootSessions(services);
      if (!sessions.length) {
        await this.reply(context, t("sessions.empty"));
        return;
      }
      const activeSessionID = services.getActiveSessionID();
      const activeListed = sessions.find((session) => session.sessionID === activeSessionID);
      const lines = sessions.map((session, index) => {
        const isActive = session.sessionID === activeSessionID;
        return (
          `${isActive ? `${t("sessions.active")} · ` : `${index + 1}. `}${session.title}\n` +
          `  ${sessionBadge(services, session.sessionID)} · ${t("sessions.created", {
            time: services.formatter.formatSessionDate(session.createdAt),
          })}\n` +
          `  📂 ${session.insideWorkspace ? "" : `⚠️ ${t("sessions.other_workspace")} · `}${truncatePlainText(session.workspaceLabel, 90)}`
        );
      });

      const rows: Array<Array<{ text: string; callback_data: string }>> = [];
      for (const [index, session] of sessions.entries()) {
        const callbackData = `sess:${session.sessionID}`;
        const isActive = session.sessionID === activeSessionID;
        // Telegram limita callback_data a 64 bytes. Si un ID fuera anómalamente
        // largo, se conserva la vía /use en lugar de enviar un botón inválido.
        if (Buffer.byteLength(callbackData, "utf8") > 64) continue;
        const marker = isActive ? `✅ ${index + 1}.` : `🎯 ${index + 1}.`;
        rows.push([
          {
            text: `${marker} ${truncatePlainText(session.title.replace(/\s+/g, " ").trim(), 34)}`,
            callback_data: callbackData,
          },
        ]);
      }

      const activeHeader = activeSessionID
        ? t("status.selected_session", {
            session: activeListed?.title || activeSessionID,
          })
        : t("status.selected_session", { session: t("common.none") });
      const activeOutsideList =
        activeSessionID && !activeListed
          ? `\n${t("sessions.active_outside", { count: sessions.length })}`
          : "";

      await this.reply(
        context,
        `🧵 ${t("sessions.title")} (${sessions.length}/${CONFIG.MAX_LISTED_SESSIONS})\n` +
          `${activeHeader}${activeOutsideList}\n\n` +
          `${lines.join("\n\n")}\n\n` +
          (rows.length ? `${t("sessions.select_hint")}\n` : `${t("sessions.use_hint")}\n`) +
          `/new — ${t("cmd.new")}`,
        rows.length ? { inline_keyboard: rows } : undefined,
      );
    } catch (error) {
      await this.reply(context, `❌ ${t("error.sessions")}\n${String(error)}`);
    }
  }
}
