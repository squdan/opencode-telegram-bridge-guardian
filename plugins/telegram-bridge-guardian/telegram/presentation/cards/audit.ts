/*
 * Tarjetas de auditoría de autoaprobaciones.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { formatDateTime, formatTime, t } from "../../../shared/i18n/index";
import { localizeAnalysisReason } from "../../../shared/analysis-reasons";
import type { AuditEntry } from "../../../opencode/services/audit.service";
import type { DecisionAuditEntry } from "../../../opencode/services/decision-audit.service";
import type { TelegramReplyMarkup } from "../../types";
import { actionData } from "../actions";
import {
  capabilityLabels,
  decisionBadge,
  escapeHtml,
  riskIcon,
  riskLabel,
  riskTone,
  truncateEnd,
} from "../render";
import { cardTitle, compactContext, type CardContext } from "./common";
import { buildPagination, clampPageOffset } from "../pagination";

function timeOf(entry: DecisionAuditEntry): string {
  return formatTime(entry.at);
}

function riskBadge(entry: DecisionAuditEntry): string {
  const tone = riskTone(entry.risk);
  return `${riskIcon(tone)} ${riskLabel(tone)}`;
}

function llmSummary(entry: DecisionAuditEntry): string {
  if (!entry.llmDecision) return t("permission.llm.unavailable");
  const decision =
    entry.llmDecision === "approve"
      ? `✅ ${t("permission.llm.approve")}`
      : entry.llmDecision === "deny"
        ? `🚫 ${t("permission.llm.deny")}`
        : `❔ ${t("permission.llm.ambiguous")}`;
  const confidence =
    typeof entry.llmConfidence === "number"
      ? ` ${Math.round(entry.llmConfidence * 100)}%`
      : "";
  return `🧠 ${decision}${confidence}`;
}

function localSummary(entry: DecisionAuditEntry): string {
  const decision = entry.localDecision?.split("/")[0] || "once";
  return decisionBadge(decision);
}

export function buildAutoApprovalList(
  sessionID: string,
  entries: readonly DecisionAuditEntry[],
  context: CardContext,
): { text: string; replyMarkup?: TelegramReplyMarkup } {
  const lines = [
    cardTitle(`🛡️ ${t("permission.audit_title")}`, formatDateTime(new Date())),
    compactContext(context),
    `🆔 ${t("common.session")}: ${escapeHtml(sessionID)}`,
  ];
  if (!entries.length) {
    lines.push("", `ℹ️ ${escapeHtml(t("permission.audit_empty"))}`);
    return {
      text: lines.join("\n"),
      replyMarkup: {
        inline_keyboard: [
          [
            {
              text: t("common.button.status"),
              callback_data: actionData.dashboardDetails(sessionID),
            },
          ],
        ],
      },
    };
  }
  lines.push("", `<i>${escapeHtml(t("permission.audit_count", { count: entries.length }))}</i>`, "");
  entries.forEach((entry, index) => {
    lines.push(
      t("permission.audit_item", {
        index: index + 1,
        risk: riskBadge(entry),
        time: timeOf(entry),
        action: escapeHtml(entry.action || t("permission.action")),
        intent: escapeHtml(truncateEnd(entry.intent || t("permission.intent.tests"), 120)),
        decision: localSummary(entry),
        llm: llmSummary(entry),
      }),
    );
  });

  const itemRow: Array<{ text: string; callback_data: string }> = [];
  entries.slice(0, 10).forEach((entry, index) => {
    itemRow.push({
      text: `🔎 ${index + 1}`,
      callback_data: actionData.autoApprovalDetail(entry.id),
    });
  });
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let index = 0; index < itemRow.length; index += 5) {
    rows.push(itemRow.slice(index, index + 5));
  }
  rows.push([
    {
      text: t("common.button.status"),
      callback_data: actionData.dashboardDetails(sessionID),
    },
    {
      text: t("common.button.refresh"),
      callback_data: actionData.dashboardAuto(sessionID),
    },
  ]);
  return { text: lines.join("\n"), replyMarkup: { inline_keyboard: rows } };
}

function auditKindIcon(kind: AuditEntry["kind"]): string {
  switch (kind) {
    case "auto-approved":
    case "manual-approved":
      return "✅";
    case "auto-denied":
    case "manual-rejected":
      return "🚫";
    default:
      return "📋";
  }
}

function auditRisk(entry: AuditEntry): string {
  const risk = entry.recommendation?.split("/")[1]?.trim() || "";
  if (!risk) return "";
  const tone = riskTone(risk);
  return `${riskIcon(tone)} ${riskLabel(tone)}`;
}

function auditLlmSummary(entry: AuditEntry): string {
  if (!entry.llmDecision) return t("permission.llm.unavailable");
  const decision =
    entry.llmDecision === "approve"
      ? `✅ ${t("permission.llm.approve")}`
      : entry.llmDecision === "deny"
        ? `🚫 ${t("permission.llm.deny")}`
        : `❔ ${t("permission.llm.ambiguous")}`;
  const confidence =
    typeof entry.llmConfidence === "number"
      ? ` ${Math.round(entry.llmConfidence * 100)}%`
      : "";
  return `🧠 ${decision}${confidence}`;
}

function auditKindLabel(kind: AuditEntry["kind"]): string {
  return t(`audit.kind.${kind}` as Parameters<typeof t>[0]);
}

function auditCounts(entries: readonly AuditEntry[]): {
  autoApproved: number;
  manualApproved: number;
  rejected: number;
  blocked: number;
  high: number;
  medium: number;
  low: number;
} {
  const result = {
    autoApproved: 0,
    manualApproved: 0,
    rejected: 0,
    blocked: 0,
    high: 0,
    medium: 0,
    low: 0,
  };
  for (const entry of entries) {
    if (entry.kind === "auto-approved") result.autoApproved += 1;
    else if (entry.kind === "manual-approved") result.manualApproved += 1;
    else if (entry.kind === "auto-denied" || entry.kind === "manual-rejected")
      result.rejected += 1;
    else result.blocked += 1;
    const risk = entry.recommendation?.split("/")[1]?.trim();
    if (risk === "alto" || risk === "crítico") result.high += 1;
    else if (risk === "medio") result.medium += 1;
    else if (risk === "bajo") result.low += 1;
  }
  return result;
}

/**
 * Auditoría completa de la última solicitud de una sesión. Incluye decisiones
 * automáticas, manuales, rechazos y bloqueos; nunca el comando completo.
 */
export function buildRequestAuditList(
  sessionID: string,
  entries: readonly AuditEntry[],
  context: CardContext,
  options: { requestToken?: string; offset?: number; pageSize?: number } = {},
): { text: string; replyMarkup?: TelegramReplyMarkup } {
  const pageSize = Math.max(1, options.pageSize ?? 9);
  const offset = clampPageOffset(options.offset ?? 0, entries.length);
  const lines = [
    cardTitle(`🛡️ ${t("audit.request_title")}`, formatDateTime(new Date())),
    compactContext(context),
    `🆔 ${t("common.session")}: ${escapeHtml(sessionID)}`,
  ];
  if (!entries.length) {
    lines.push("", `ℹ️ ${escapeHtml(t("audit.request_empty"))}`);
    return {
      text: lines.join("\n"),
      replyMarkup: {
        inline_keyboard: [
          [
            {
              text: t("common.button.status"),
              callback_data: actionData.dashboardDetails(sessionID),
            },
          ],
        ],
      },
    };
  }

  const counts = auditCounts(entries);
  lines.push(
    "",
    `📊 ${escapeHtml(
      t("audit.summary_counts", {
        total: entries.length,
        auto: counts.autoApproved,
        manual: counts.manualApproved,
        rejected: counts.rejected,
        blocked: counts.blocked,
      }),
    )}`,
  );
  if (counts.high || counts.medium || counts.low) {
    lines.push(
      `⚠️ ${escapeHtml(
        t("audit.summary_risk", {
          high: counts.high,
          medium: counts.medium,
          low: counts.low,
        }),
      )}`,
    );
  }

  const pageEntries = entries.slice(offset, offset + pageSize);
  const pagination = buildPagination({
    items: pageEntries,
    total: entries.length,
    offset,
    pageSize,
    columns: 5,
    navPlacement: "separate",
    labels: {
      previous: t("common.button.previous"),
      next: t("common.button.next"),
    },
    itemButton: (entry, globalIndex) => {
      const data = actionData.auditDetail(entry.id);
      return data ? { text: `🔎 ${globalIndex + 1}`, callback_data: data } : null;
    },
    previousButton: (nextOffset) => {
      const data = actionData.auditPage(sessionID, nextOffset);
      return data ? { text: t("common.button.previous"), callback_data: data } : null;
    },
    nextButton: (nextOffset) => {
      const data = actionData.auditPage(sessionID, nextOffset);
      return data ? { text: t("common.button.next"), callback_data: data } : null;
    },
  });

  lines.push(
    `<i>${escapeHtml(
      t("audit.range", {
        start: pagination.visibleStart,
        end: pagination.visibleEnd,
        total: entries.length,
      }),
    )}</i>`,
    "",
  );
  pageEntries.forEach((entry, index) => {
    lines.push(
      t("audit.item_line", {
        index: pagination.offset + index + 1,
        icon: auditKindIcon(entry.kind),
        time: escapeHtml(formatTime(entry.at)),
        action: escapeHtml(entry.action || t("permission.action")),
        local: localSummaryForAudit(entry),
        llm: auditLlmSummary(entry),
      }),
    );
  });

  const footer: Array<{ text: string; callback_data: string }> = [];
  if (options.requestToken) {
    const data = actionData.request(options.requestToken);
    if (data) footer.push({ text: t("common.button.request"), callback_data: data });
  }
  const statusData = actionData.dashboardDetails(sessionID);
  if (statusData) {
    footer.push({ text: t("common.button.status"), callback_data: statusData });
  }
  const refreshData = actionData.auditPage(sessionID, offset);
  if (refreshData) {
    footer.push({ text: t("common.button.refresh"), callback_data: refreshData });
  }

  return {
    text: lines.join("\n"),
    replyMarkup: {
      inline_keyboard: footer.length ? [...pagination.rows, footer] : pagination.rows,
    },
  };
}

export function buildRequestAuditDetail(
  entry: AuditEntry,
  context: CardContext,
  options: { backOffset?: number } = {},
): { text: string; replyMarkup?: TelegramReplyMarkup } {
  const lines: string[] = [
    cardTitle(`🛡️ ${t("audit.detail_title")}`, formatDateTime(new Date(entry.at))),
    compactContext(context),
    `🆔 ${t("common.session")}: ${escapeHtml(entry.sessionID)}`,
    `${t("audit.detail_kind")}: ${escapeHtml(auditKindLabel(entry.kind))}`,
    `${t("permission.risk")}: ${auditRisk(entry) || t("common.unknown")} · ${localSummaryForAudit(entry)}`,
  ];
  if (entry.action) {
    lines.push(`${t("audit.field.action", { value: escapeHtml(entry.action) })}`);
  }
  if (entry.summary) {
    lines.push(
      "",
      `<b>📝 ${escapeHtml(t("audit.detail_summary"))}</b>`,
      `<code>${escapeHtml(truncateEnd(entry.summary, 400))}</code>`,
    );
  } else {
    lines.push("", `ℹ️ ${escapeHtml(t("audit.detail_no_summary"))}`);
  }
  if (entry.capabilities?.length) {
    lines.push(
      `🧩 ${escapeHtml(t("permission.capabilities"))}: ${escapeHtml(
        capabilityLabels(entry.capabilities).join(", "),
      )}`,
    );
  }
  lines.push("", `<b>🧭 ${escapeHtml(t("permission.local_title"))}</b>`);
  lines.push(
    escapeHtml(
      t("permission.local_reason", {
        reason: truncateEnd(
          localizeAnalysisReason({
            code: entry.localReasonCode,
            params: entry.localReasonParams,
            fallback: entry.localReason || entry.recommendation || t("common.unknown"),
          }),
          700,
        ),
      }),
    ),
  );
  lines.push("", `<b>🧠 ${escapeHtml(t("permission.llm_title"))}</b>`);
  const model = entry.llmModel || entry.llm;
  if (model) lines.push(`🤖 ${escapeHtml(model)}`);
  lines.push(auditLlmSummary(entry));
  if (entry.llmReason) {
    lines.push(
      escapeHtml(
        t("permission.llm.reason", {
          reason: truncateEnd(entry.llmReason, 1000),
        }),
      ),
    );
  }
  if (entry.llmCapabilities?.length) {
    lines.push(
      `🧩 ${escapeHtml(capabilityLabels(entry.llmCapabilities).join(", "))}`,
    );
  }
  if (entry.reason) {
    lines.push("", `<b>📋 ${escapeHtml(t("audit.detail_reason"))}</b>`);
    lines.push(escapeHtml(truncateEnd(entry.reason, 700)));
  }
  if (entry.commandHash) {
    lines.push(
      `🔑 ${t("permission.hash")}: <code>${escapeHtml(entry.commandHash.slice(0, 16))}</code>`,
    );
  }
  const row: Array<{ text: string; callback_data: string }> = [];
  const back =
    actionData.auditPage(entry.sessionID, options.backOffset ?? 0) ||
    actionData.auditSession(entry.sessionID);
  if (back) row.push({ text: t("common.button.back_list"), callback_data: back });
  const status = actionData.dashboardDetails(entry.sessionID);
  if (status) row.push({ text: t("common.button.status"), callback_data: status });
  return {
    text: lines.join("\n"),
    ...(row.length ? { replyMarkup: { inline_keyboard: [row] } } : {}),
  };
}

function localSummaryForAudit(entry: AuditEntry): string {
  const decision = entry.localDecision?.split("/")[0] || "once";
  return decisionBadge(decision);
}

export function buildAutoApprovalDetail(
  entry: DecisionAuditEntry,
  context: CardContext,
): { text: string; replyMarkup?: TelegramReplyMarkup } {
  const lines: string[] = [
    cardTitle(`🛡️ ${t("permission.audit_detail_title")}`, formatDateTime(new Date(entry.at))),
    compactContext(context),
    `🆔 ${t("common.session")}: ${escapeHtml(entry.sessionID)}`,
    `${t("permission.intent_label")}: ${escapeHtml(entry.intent || t("permission.intent.tests"))}`,
    `${t("permission.risk")}: ${riskBadge(entry)} · ${localSummary(entry)}`,
  ];
  const caps = entry.capabilities?.length
    ? capabilityLabels(entry.capabilities).join(", ")
    : "";
  if (caps) lines.push(`🧩 ${t("permission.capabilities")}: ${escapeHtml(caps)}`);

  lines.push("", `<b>🧭 ${escapeHtml(t("permission.local_title"))}</b>`);
  if (entry.localReason) {
    lines.push(
      `${escapeHtml(
        t("permission.local_reason", {
          reason: truncateEnd(
            localizeAnalysisReason({
              code: entry.localReasonCode,
              params: entry.localReasonParams,
              fallback: entry.localReason,
            }),
            700,
          ),
        }),
      )}`,
    );
  }
  lines.push("", `<b>🧠 ${escapeHtml(t("permission.llm_title"))}</b>`);
  lines.push(entry.llmModel ? `🤖 ${escapeHtml(entry.llmModel)}` : "");
  lines.push(llmSummary(entry));
  if (entry.llmReason) {
    lines.push(`${escapeHtml(t("permission.llm.reason", { reason: truncateEnd(entry.llmReason, 1000) }))}`);
  }
  if (entry.autoReason) {
    lines.push("", `<b>🛡️ ${escapeHtml(t("permission.policy_title"))}</b>`);
    lines.push(escapeHtml(truncateEnd(entry.autoReason, 700)));
  }
  if (entry.blockedCapabilities?.length) {
    lines.push(
      escapeHtml(
        t("permission.blocked_caps", {
          caps: capabilityLabels(entry.blockedCapabilities).join(", "),
        }),
      ),
    );
  }
  if (entry.summary) {
    lines.push("", `<b>📝 ${escapeHtml(t("permission.audit_summary"))}</b>`);
    lines.push(`<code>${escapeHtml(entry.summary)}</code>`);
  }
  if (entry.commandHash) {
    lines.push(`🔑 ${t("permission.hash")}: <code>${escapeHtml(entry.commandHash.slice(0, 16))}</code>`);
  }
  return {
    text: lines.join("\n"),
    replyMarkup: {
      inline_keyboard: [
        [
          {
            text: t("common.button.back_list"),
            callback_data: actionData.dashboardAuto(entry.sessionID),
          },
          {
            text: t("common.button.status"),
            callback_data: actionData.dashboardDetails(entry.sessionID),
          },
        ],
      ],
    },
  };
}
