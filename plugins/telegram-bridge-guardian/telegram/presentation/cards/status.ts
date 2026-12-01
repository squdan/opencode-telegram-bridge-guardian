/*
 * Panel de estado compacto (mensaje fijado) y detalle de sesión.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { formatMoney, formatNumber, formatTime, t, type I18nKey } from "../../../shared/i18n/index";
import { formatDuration } from "../../../shared/time";
import type { TelegramReplyMarkup } from "../../types";
import { actionData } from "../actions";
import { escapeHtml, joinCard, truncateEnd } from "../render";
import { cardTitle, compactContext, shortTitle, type CardContext } from "./common";

export type StatusKind =
  | "idle"
  | "running"
  | "retry"
  | "waiting_permission"
  | "waiting_form"
  | "failed"
  | "interrupted"
  | "succeeded"
  | "unknown";

const STATUS_KEYS: Record<StatusKind, I18nKey> = {
  idle: "status.idle",
  running: "status.running",
  retry: "status.retry",
  waiting_permission: "status.waiting_permission",
  waiting_form: "status.waiting_form",
  failed: "status.failed",
  interrupted: "status.interrupted",
  succeeded: "status.succeeded",
  unknown: "status.unknown",
};

export type DecisionCounts = {
  manualApproved: number;
  autoApproved: number;
  manualRejected: number;
};

export type StatusSnapshot = {
  sessionID: string;
  title?: string;
  context: CardContext;
  status: StatusKind;
  durationMs: number;
  lastActivityMs: number;
  pendingPermissions: number;
  pendingForms: number;
  subagents: number;
  activeSubagents: number;
  shells: number;
  queued: number;
  background: number;
  tools?: string[];
  step?: string;
  /** true si el panel pertenece a una solicitud ya cerrada. */
  requestFinalized?: boolean;
  /** Inicio de la solicitud que representa el panel. */
  requestStartedAt?: number;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalCost: number;
  };
  decisions?: DecisionCounts;
  /** Número de decisiones auditables de la solicitud actual. */
  auditCount?: number;
  /** Token del snapshot de la solicitud original, si sigue disponible. */
  requestToken?: string;
  updatedAt?: number;
};

export function statusLabel(kind: StatusKind): string {
  return t(STATUS_KEYS[kind] || "status.unknown");
}

function pendingText(model: StatusSnapshot): string {
  const parts: string[] = [];
  if (model.pendingPermissions) {
    parts.push(`${model.pendingPermissions} ${t("permission.title").toLowerCase()}`);
  }
  if (model.pendingForms) parts.push(`${model.pendingForms} ${t("form.title").toLowerCase()}`);
  return parts.join(" · ");
}

function decisionsLine(model: StatusSnapshot): string {
  const decisions = model.decisions;
  if (!decisions) return "";
  return t("status.decisions", {
    manual: decisions.manualApproved,
    auto: decisions.autoApproved,
    rejected: decisions.manualRejected,
  });
}

export function buildStatusCard(model: StatusSnapshot): {
  text: string;
  replyMarkup?: TelegramReplyMarkup;
} {
  const lines = [
    cardTitle(statusLabel(model.status), formatDuration(model.durationMs)),
    compactContext(model.context),
    model.requestFinalized === undefined
      ? ""
      : model.requestFinalized
        ? t("status.request_final")
        : t("status.request_live"),
    model.title ? `📝 ${escapeHtml(shortTitle(model.title, 80))}` : "",
    model.step ? `🎯 ${t("status.step", { step: escapeHtml(truncateEnd(model.step, 90)) })}` : "",
    `🕒 ${t("status.last_activity", {
      duration:
        model.lastActivityMs < 1000 ? t("common.now") : formatDuration(model.lastActivityMs),
    })}`,
  ];
  const pending = pendingText(model);
  if (pending) lines.push(`⚠️ ${escapeHtml(pending)}`);
  const decisions = decisionsLine(model);
  if (decisions) lines.push(decisions);
  if (model.subagents > 0) {
    lines.push(
      model.activeSubagents > 0
        ? t("status.subagents_active", {
            count: model.subagents,
            active: model.activeSubagents,
          })
        : t("status.subagents", { count: model.subagents }),
    );
  }
  if (model.shells || model.queued || model.background) {
    lines.push(
      [
        model.shells ? t("status.shells", { count: model.shells }) : "",
        model.queued ? t("status.queued", { count: model.queued }) : "",
        model.background ? t("status.background", { count: model.background }) : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  if (model.usage) {
    const parts: string[] = [];
    if (model.usage.inputTokens || model.usage.outputTokens) {
      parts.push(
        t("status.tokens", {
          input: formatNumber(model.usage.inputTokens),
          output: formatNumber(model.usage.outputTokens),
        }),
      );
    }
    if (model.usage.totalCost > 0) {
      parts.push(t("status.cost", { cost: formatMoney(model.usage.totalCost) }));
    }
    if (parts.length) lines.push(`📊 ${parts.join(" · ")}`);
  }
  if (model.lastActivityMs >= 120000 && model.status === "running") {
    lines.push(`⚠️ ${t("status.no_activity_warning", { duration: formatDuration(model.lastActivityMs) })}`);
  }
  if (model.updatedAt) {
    lines.push(
      `<i>${escapeHtml(
        t("status.updated_at", {
          time: formatTime(model.updatedAt),
        }),
      )}</i>`,
    );
  }
  const buttons: Array<Array<{ text: string; callback_data: string }>> = [
    [
      { text: t("common.button.pending"), callback_data: actionData.dashboardPending() },
      {
        text: t("common.button.details"),
        callback_data: actionData.dashboardDetails(model.sessionID),
      },
      { text: "🔄", callback_data: actionData.dashboardRefresh() },
    ],
  ];
  if (model.requestToken || (model.auditCount || 0) > 0) {
    const row: Array<{ text: string; callback_data: string }> = [];
    if (model.requestToken) {
      row.push({
        text: t("common.button.request"),
        callback_data: actionData.request(model.requestToken),
      });
    }
    if ((model.auditCount || 0) > 0) {
      row.push({
        text: `${t("common.button.audit")} (${model.auditCount})`,
        callback_data: actionData.dashboardAuto(model.sessionID),
      });
    }
    if (row.length) buttons.push(row);
  }
  return { text: joinCard(lines), replyMarkup: { inline_keyboard: buttons } };
}

function usageSection(model: StatusSnapshot): string {
  if (!model.usage) return "";
  const parts: string[] = [];
  if (model.usage.inputTokens || model.usage.outputTokens) {
    parts.push(
      t("status.tokens", {
        input: formatNumber(model.usage.inputTokens),
        output: formatNumber(model.usage.outputTokens),
      }),
    );
  }
  if (model.usage.totalCost > 0) {
    parts.push(t("status.cost", { cost: formatMoney(model.usage.totalCost) }));
  }
  return parts.length ? parts.join(" · ") : "";
}

export function buildStatusDetails(
  model: StatusSnapshot,
  _longText = "",
  options: { canInterrupt?: boolean } = {},
): { text: string; replyMarkup?: TelegramReplyMarkup } {
  const sections: string[] = [];
  sections.push(
    [
      `<b>📊 ${escapeHtml(t("status.details_title"))}</b> · <code>${escapeHtml(nowTime())}</code>`,
      compactContext(model.context),
      `🆔 ${t("common.session")}: <code>${escapeHtml(model.sessionID)}</code>`,
    ].join("\n"),
  );
  if (model.title) {
    sections.push(`<b>${escapeHtml(t("status.section.title"))}</b>\n${escapeHtml(shortTitle(model.title, 140))}`);
  }
  sections.push(
    [
      `<b>${escapeHtml(t("status.section.state"))}</b>`,
      `${statusLabel(model.status)} · ⏱️ ${formatDuration(model.durationMs)}`,
      `🕒 ${escapeHtml(
        t("status.last_activity", {
          duration:
            model.lastActivityMs < 1000 ? t("common.now") : formatDuration(model.lastActivityMs),
        }),
      )}`,
      model.step
        ? `🎯 ${escapeHtml(t("status.step", { step: truncateEnd(model.step, 120) }))}`
        : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );

  const activity: string[] = [];
  if (model.subagents > 0) {
    activity.push(
      model.activeSubagents > 0
        ? t("status.subagents_active", { count: model.subagents, active: model.activeSubagents })
        : t("status.subagents", { count: model.subagents }),
    );
  }
  if (model.shells || model.queued || model.background) {
    activity.push(
      [
        model.shells ? t("status.shells", { count: model.shells }) : "",
        model.queued ? t("status.queued", { count: model.queued }) : "",
        model.background ? t("status.background", { count: model.background }) : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  if (model.tools?.length) {
    activity.push(
      `🧰 ${escapeHtml(t("status.tools_used", { tools: model.tools.join(", ") }))}`,
    );
  }
  if (activity.length) {
    sections.push(`<b>${escapeHtml(t("status.section.activity"))}</b>\n${activity.join("\n")}`);
  }

  if (model.pendingPermissions || model.pendingForms) {
    sections.push(
      `⚠️ ${escapeHtml(
        t("status.pending", {
          pending: pendingText(model),
        }),
      )}`,
    );
  }

  const decisions = decisionsLine(model);
  if (decisions) {
    sections.push(`<b>${escapeHtml(t("status.section.decisions"))}</b>\n${decisions}`);
  }

  const usage = usageSection(model);
  if (usage) {
    sections.push(`<b>${escapeHtml(t("status.section.usage"))}</b>\n${usage}`);
  }

  if (model.updatedAt) {
    sections.push(
      `<i>${escapeHtml(
        t("status.updated_short", {
          time: formatTime(model.updatedAt),
        }),
      )}</i>`,
    );
  }

  const firstRow: Array<{ text: string; callback_data: string }> = [
    { text: t("common.button.pending"), callback_data: actionData.dashboardPending() },
    {
      text: `${t("common.button.audit")}${model.auditCount ? ` (${model.auditCount})` : ""}`,
      callback_data: actionData.dashboardAuto(model.sessionID),
    },
    {
      text: t("common.button.refresh"),
      callback_data: actionData.dashboardDetails(model.sessionID),
    },
  ];
  const rows: Array<Array<{ text: string; callback_data: string }>> = [firstRow];
  if (model.requestToken) {
    rows.push([
      {
        text: t("common.button.request"),
        callback_data: actionData.request(model.requestToken),
      },
    ]);
  }
  if (options.canInterrupt) {
    rows.push([
      {
        text: t("common.button.interrupt"),
        callback_data: actionData.sessionInterrupt(model.sessionID),
      },
    ]);
  }
  return {
    text: sections.join("\n\n"),
    replyMarkup: { inline_keyboard: rows },
  };
}

function nowTime(): string {
  return formatTime(new Date());
}
