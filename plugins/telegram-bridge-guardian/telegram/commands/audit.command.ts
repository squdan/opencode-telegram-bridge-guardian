/*
 * Comando /audit.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Sin argumentos, muestra las sesiones activas y un botón por sesión. Al
 * pulsarlo se abre la auditoría completa de la última petición de esa sesión.
 * `/audit policy` mantiene la auditoría de cambios de política.
 */
import { t } from "../../shared/i18n/index";
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import { actionData } from "../presentation/actions";

function isActiveState(state: {
  running: boolean;
  executing: boolean;
  status: string;
}): boolean {
  return (
    state.running ||
    state.executing ||
    state.status === "busy" ||
    state.status === "retry"
  );
}

export class AuditCommand extends BaseTelegramCommand {
  readonly names = ["/audit", "/auditoria", "/auditoría"] as const;
  get description(): string {
    return t("cmd.audit");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    const { services } = context;
    const args = context.args.trim().toLowerCase();
    const requested = Number(args.split(/\s+/)[0]);
    const limit = Number.isFinite(requested) && requested > 0 ? Math.min(50, requested) : 20;
    if (args.startsWith("policy") || args.startsWith("politica") || args.startsWith("política")) {
      await this.reply(context, services.auditLog.formatPolicy(limit));
      return;
    }

    const pendingPermissionSessions = new Set(
      [...services.pendingPermissionCardsByToken.values()].map((pending) => pending.sessionID),
    );
    const active = [...services.sessionStatesByID.entries()]
      .filter(([sessionID, state]) => {
        const pending =
          pendingPermissionSessions.has(sessionID) ||
          services.pendingFormTitleBySessionID.has(sessionID);
        if (!isActiveState(state) && !pending) return false;
        try {
          return !services.sessionTree.isSubagentSession(sessionID);
        } catch {
          return true;
        }
      })
      .sort((left, right) => {
        const leftAt = Math.max(left[1].lastActivityAt || 0, left[1].startedAt || 0);
        const rightAt = Math.max(right[1].lastActivityAt || 0, right[1].startedAt || 0);
        return rightAt - leftAt;
      })
      .slice(0, Math.min(limit, 10));

    if (!active.length) {
      await this.reply(context, t("audit.no_active"));
      return;
    }

    const lines = [t("audit.active_title", { count: active.length }), ""];
    const rows: Array<Array<{ text: string; callback_data: string }>> = [];
    active.forEach(([sessionID, state], index) => {
      const title = state.title || sessionID;
      const status = services.pendingFormTitleBySessionID.has(sessionID)
        ? t("sessions.badge.form")
        : pendingPermissionSessions.has(sessionID)
          ? t("sessions.badge.permission")
          : state.status === "retry"
            ? t("status.retry")
            : isActiveState(state)
              ? t("sessions.badge.running")
              : t("sessions.badge.idle");
      lines.push(
        t("audit.active_item", {
          index: index + 1,
          title,
          status,
        }),
      );
      const callbackData = actionData.auditSession(sessionID);
      if (callbackData) {
        rows.push([
          {
            text: `🛡️ ${index + 1}. ${title.length > 32 ? `${title.slice(0, 31)}…` : title}`,
            callback_data: callbackData,
          },
        ]);
      }
    });
    lines.push("", t("audit.active_hint"));
    await this.reply(context, lines.join("\n"), { inline_keyboard: rows });
  }
}
