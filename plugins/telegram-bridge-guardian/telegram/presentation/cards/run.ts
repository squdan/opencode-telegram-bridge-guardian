/*
 * Tarjetas de ejecución: inicio, cierre, error e interrupción.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { t, formatMoney, formatNumber } from "../../../shared/i18n/index";
import { formatDuration } from "../../../shared/time";
import type { TelegramReplyMarkup } from "../../types";
import { actionData } from "../actions";
import { joinCard, escapeHtml, truncateEnd } from "../render";
import { cardTitle, compactContext, nowTime, shortTitle, type CardContext } from "./common";
import type { RunReportStatus } from "../../../opencode/types";

export type RunStartedModel = {
  context: CardContext;
  sessionID: string;
  title?: string;
  subagent?: boolean;
  metadataPending?: boolean;
  requestToken?: string;
  statusToken?: string;
};

export function buildRunStartedCard(model: RunStartedModel): {
  text: string;
  replyMarkup?: TelegramReplyMarkup;
} {
  const title = model.subagent
    ? t("run.started_subagent")
    : model.metadataPending
      ? t("run.started_pending_metadata")
      : t("run.started");
  const lines = [
    cardTitle(title, nowTime()),
    compactContext(model.context),
    model.title ? `📝 ${escapeHtml(shortTitle(model.title))}` : "",
  ];
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  if (model.statusToken) {
    rows.push([
      {
        text: t("common.button.status"),
        callback_data: actionData.runStatus(model.statusToken),
      },
    ]);
  } else if (model.sessionID) {
    rows.push([
      {
        text: t("common.button.status"),
        callback_data: actionData.dashboardDetails(model.sessionID),
      },
    ]);
  }
  if (model.requestToken) {
    rows.push([
      {
        text: t("common.button.request"),
        callback_data: actionData.request(model.requestToken),
      },
    ]);
  }
  return {
    text: joinCard(lines),
    ...(rows.length ? { replyMarkup: { inline_keyboard: rows } } : {}),
  };
}

export type RunCloseModel = {
  context: CardContext;
  sessionID: string;
  title?: string;
  durationMs: number;
  incidents: boolean;
  unknownSubagents: boolean;
  subagents: {
    total: number;
    succeeded: number;
    failed: number;
    interrupted: number;
    unknown: number;
  };
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalCost: number;
  };
  resultToken?: string;
  statusToken?: string;
  decisions?: {
    manualApproved: number;
    autoApproved: number;
    manualRejected: number;
  };
  report?: RunReportStatus;
};

/**
 * Línea compacta del informe de permisos. Se omite cuando la función está
 * desactivada para no añadir ruido a cada cierre. La ruta y el error se
 * escapan porque se interpolan en HTML.
 */
function reportLine(report?: RunReportStatus): string {
  if (!report || report.status === "disabled") return "";
  if (report.status === "error") {
    return t("run.report_error", {
      error: escapeHtml(truncateEnd(report.error, 300)),
    });
  }
  if (report.total <= 0) return "";
  const path = `<code>${escapeHtml(report.path)}</code>`;
  return t("run.report_written", { path, total: report.total });
}

export function buildRunCloseCard(model: RunCloseModel): {
  text: string;
  replyMarkup?: TelegramReplyMarkup;
} {
  const title = model.incidents ? t("run.completed_with_incidents") : t("run.completed");
  const lines = [
    cardTitle(title, formatDuration(model.durationMs)),
    compactContext(model.context),
    model.title ? `📝 ${escapeHtml(shortTitle(model.title))}` : "",
  ];
  if (model.decisions) {
    const total =
      model.decisions.manualApproved +
      model.decisions.autoApproved +
      model.decisions.manualRejected;
    if (total > 0) {
      lines.push(
        t("status.decisions", {
          manual: model.decisions.manualApproved,
          auto: model.decisions.autoApproved,
          rejected: model.decisions.manualRejected,
        }),
      );
    }
  }
  const report = reportLine(model.report);
  if (report) lines.push(report);
  if (model.subagents.total > 0) {
    lines.push(
      model.unknownSubagents
        ? t("run.subagents_unconfirmed", { ...model.subagents })
        : t("run.subagents_summary", { ...model.subagents }),
    );
  }
  if (model.incidents) lines.push(`⚠️ ${escapeHtml(t("run.incidents_warning"))}`);
  if (model.usage) {
    if (model.usage.inputTokens || model.usage.outputTokens) {
      lines.push(
        `📊 ${t("status.tokens", {
          input: formatNumber(model.usage.inputTokens),
          output: formatNumber(model.usage.outputTokens),
        })}`,
      );
    }
    if (model.usage.totalCost > 0) {
      lines.push(`💰 ${t("status.cost", { cost: formatMoney(model.usage.totalCost) })}`);
    }
  }
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  const firstRow: Array<{ text: string; callback_data: string }> = [];
  if (model.resultToken) {
    firstRow.push({
      text: t("common.button.result"),
      callback_data: actionData.result(model.resultToken),
    });
  }
  firstRow.push({
    text: t("common.button.status"),
    callback_data: model.statusToken
      ? actionData.runStatus(model.statusToken)
      : actionData.dashboardDetails(model.sessionID),
  });
  rows.push(firstRow);
  const decisionCount = model.decisions
    ? model.decisions.manualApproved +
      model.decisions.autoApproved +
      model.decisions.manualRejected
    : 0;
  if (decisionCount > 0) {
    rows.push([
      {
        text: `${t("common.button.audit")} (${decisionCount})`,
        callback_data: actionData.dashboardAuto(model.sessionID),
      },
    ]);
  }
  return { text: joinCard(lines), replyMarkup: { inline_keyboard: rows } };
}

export type RunTerminalModel = {
  context: CardContext;
  sessionID: string;
  kind: "error" | "interrupted";
  detail?: string;
  durationMs?: number;
  statusToken?: string;
  report?: RunReportStatus;
};

export function buildRunTerminalCard(model: RunTerminalModel): {
  text: string;
  replyMarkup?: TelegramReplyMarkup;
} {
  const title = model.kind === "error" ? t("run.error") : t("run.interrupted");
  const lines = [
    cardTitle(title, nowTime()),
    compactContext(model.context),
    model.durationMs && model.durationMs > 0
      ? `⏱️ ${escapeHtml(formatDuration(model.durationMs))}`
      : "",
    model.detail
      ? escapeHtml(truncateEnd(model.detail, 700))
      : escapeHtml(
          model.kind === "error" ? t("run.error_lost_event") : t("run.interrupted_lost_event"),
        ),
  ];
  const report = reportLine(model.report);
  if (report) lines.push(report);
  if (model.kind === "error") lines.push(t("run.support_hint"));
  return {
    text: joinCard(lines),
    replyMarkup: {
      inline_keyboard: [
        [
          {
            text: t("common.button.status"),
            callback_data: model.statusToken
              ? actionData.runStatus(model.statusToken)
              : actionData.dashboardDetails(model.sessionID),
          },
        ],
      ],
    },
  };
}
