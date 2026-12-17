/*
 * Tarjetas de permiso: vista compacta, detalles y sub-vistas de análisis.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El comando completo nunca aparece en la tarjeta principal, el recordatorio,
 * la bandeja ni las tarjetas de decisión. Solo se muestra en la vista explícita
 * `🔎 Comando`, redactado y truncado.
 */
import { t } from "../../../shared/i18n/index";
import type { PendingPermission, PendingPermissionDetail } from "../../../opencode/types";
import type { TelegramReplyMarkup } from "../../types";
import { actionData } from "../actions";
import {
  capabilityLabels,
  decisionBadge,
  escapeHtml,
  joinCard,
  oneLine,
  riskIcon,
  riskLabel,
  riskTone,
  truncateEnd,
  type RiskTone,
} from "../render";
import { cardTitle, compactContext, nowTime, type CardContext } from "./common";

export type PermissionCardOptions = {
  alwaysSafe: boolean;
  canAnalyze: boolean;
  interactive: boolean;
  hasAdvisory?: boolean;
};

type Button = { text: string; callback_data: string };

function safeIntent(detail: PendingPermissionDetail): string {
  return detail.intent || t("permission.intent.tests");
}

function detailRisk(detail: PendingPermissionDetail): {
  tone: RiskTone;
  icon: string;
  label: string;
} {
  const tone = riskTone(detail.recommendation.risk);
  return { tone, icon: riskIcon(tone), label: riskLabel(tone) };
}

function llmBadge(detail: PendingPermissionDetail, includeNotRun = false): string {
  if (detail.llmStatus === "pending") return t("permission.llm.pending");
  if (detail.llmStatus === "unavailable") return t("permission.llm.unavailable");
  if (detail.llmStatus === "failed") return t("permission.llm.failed");
  if (detail.llmStatus !== "ok") {
    return includeNotRun ? t("permission.llm.not_run") : "";
  }
  const decision =
    detail.llmDecision === "approve"
      ? `✅ ${t("permission.llm.approve")}`
      : detail.llmDecision === "deny"
        ? `🚫 ${t("permission.llm.deny")}`
        : `❔ ${t("permission.llm.ambiguous")}`;
  const confidence =
    typeof detail.llmConfidence === "number"
      ? Math.round(detail.llmConfidence * 100)
      : 0;
  return t("permission.llm.ok", { decision, confidence });
}

function inlineCodeHint(detail: PendingPermissionDetail): string {
  const command = detail.command || "";
  if (!/(?:<<|--input-type|-e\b|-c\b)/.test(command)) return "";
  const caps = new Set([...(detail.blockedCapabilities || []), ...(detail.capabilities || [])]);
  return caps.has("proc.inline") || caps.has("proc.exec")
    ? t("permission.hint.inline_code")
    : "";
}

function autoBlock(detail: PendingPermissionDetail): string {
  if (detail.autoStatus === "blocked") {
    const reason = escapeHtml(truncateEnd(detail.autoReason || t("permission.recommendation.ask"), 180));
    return `🛡️ ${t("permission.not_auto_approved")}: ${reason}`;
  }
  if (detail.autoStatus === "inactive") {
    return `🛡️ ${t("permission.auto_inactive", {
      reason: escapeHtml(truncateEnd(detail.autoReason || t("common.unavailable"), 120)),
    })}`;
  }
  if (detail.autoStatus === "denied" || detail.autoStatus === "advisory") {
    return `🛡️ ${t("permission.auto_advice_deny", {
      reason: escapeHtml(truncateEnd(detail.autoReason || t("common.unknown"), 140)),
    })}`;
  }
  if (detail.autoStatus === "failed") {
    return `🛡️ ${t("permission.auto_failed", {
      reason: escapeHtml(truncateEnd(detail.autoReason || t("common.unknown"), 120)),
    })}`;
  }
  return "";
}

function tmpHint(detail: PendingPermissionDetail): string {
  const caps = new Set([...(detail.blockedCapabilities || []), ...(detail.capabilities || [])]);
  if (!caps.has("outside.workspace")) return "";
  if (!/(^|[^\w])\/tmp\//.test(detail.command || "")) return "";
  if (/\/tmp\/opencode\//.test(detail.command || "")) return "";
  return t("permission.hint.tmp");
}

function blockedHints(detail: PendingPermissionDetail): string[] {
  const hints: string[] = [];
  const caps = new Set([...(detail.blockedCapabilities || []), ...(detail.capabilities || [])]);
  if (caps.has("proc.exec")) hints.push(t("permission.hint.proc_exec"));
  if (caps.has("proc.inline")) hints.push(t("permission.hint.inline_code"));
  const inline = inlineCodeHint(detail);
  if (inline) hints.push(inline);
  if (caps.has("outside.workspace")) hints.push(t("permission.hint.outside"));
  const tmp = tmpHint(detail);
  if (tmp) hints.push(tmp);
  if (caps.has("env.path")) hints.push(t("permission.hint.env_path"));
  return hints;
}

export function permissionKeyboard(
  token: string,
  options: PermissionCardOptions,
): TelegramReplyMarkup {
  const decisions: Button[] = [
    { text: t("permission.decision.once"), callback_data: actionData.permission(token, "once") },
  ];
  if (options.alwaysSafe) {
    decisions.push({
      text: t("permission.decision.always"),
      callback_data: actionData.permission(token, "always"),
    });
  }
  decisions.push({
    text: t("permission.decision.reject"),
    callback_data: actionData.permission(token, "reject"),
  });
  const secondary: Button[] = [];
  if (options.canAnalyze) {
    secondary.push({
      text: options.hasAdvisory ? t("common.button.reanalyze") : t("common.button.analyze"),
      callback_data: actionData.analyze(token),
    });
  }
  secondary.push({
    text: t("common.button.details"),
    callback_data: actionData.permissionDetails(token),
  });
  secondary.push({
    text: t("common.button.command"),
    callback_data: actionData.permissionCommand(token, 0),
  });
  return { inline_keyboard: [decisions, secondary] };
}

export function buildPermissionCard(
  pending: PendingPermission,
  context: CardContext,
  options: PermissionCardOptions,
): { text: string; replyMarkup?: TelegramReplyMarkup } {
  const count = pending.requestIDs.length;
  const title =
    count === 1
      ? t("permission.title")
      : t("permission.title_grouped", { count });
  const lines: string[] = [
    cardTitle(`⚠️ ${title}`, nowTime()),
    compactContext(context),
  ];

  const shown = pending.details.slice(0, 3);
  shown.forEach((detail, index) => {
    const risk = detailRisk(detail);
    lines.push(
      `${index + 1}/${pending.details.length} · ${risk.icon} ${escapeHtml(
        detail.action || t("permission.action"),
      )}`,
    );
    lines.push(`${t("permission.intent_label")}: ${escapeHtml(safeIntent(detail))}`);
    const caps = capabilityLabels(detail.capabilities);
    if (caps.length) lines.push(`🧩 ${t("permission.capabilities")}: ${escapeHtml(caps.join(", "))}`);
    lines.push(
      t("permission.local_decision", {
        decision: decisionBadge(detail.recommendation.decision),
        risk: `${risk.icon} ${escapeHtml(risk.label)}`,
      }),
    );
    const llm = llmBadge(detail);
    if (llm) lines.push(llm);
    const auto = autoBlock(detail);
    if (auto) lines.push(auto);
  });
  if (pending.details.length > shown.length) {
    lines.push(t("common.and_more", { count: pending.details.length - shown.length }));
  }

  if (pending.uncertain) {
    lines.push(`⚠️ ${escapeHtml(t("permission.uncertain"))}`);
  } else if (!options.interactive) {
    lines.push(`💬 ${escapeHtml(t("permission.two_way_disabled"))}`);
  }
  if (!pending.sourceMessageID) {
    lines.push(`ℹ️ ${escapeHtml(t("permission.source_missing"))}`);
  }

  const replyMarkup =
    options.interactive && !pending.uncertain
      ? permissionKeyboard(pending.token, options)
      : undefined;
  return { text: joinCard(lines), ...(replyMarkup ? { replyMarkup } : {}) };
}

function detailSection(
  detail: PendingPermissionDetail,
  index: number,
  total: number,
): string {
  const risk = detailRisk(detail);
  const lines: string[] = [
    `<b>${escapeHtml(
      t("permission.detail_section", {
        index: index + 1,
        total,
        action: detail.action || t("permission.action"),
      }),
    )}</b>`,
    `${t("permission.intent_label")}: ${escapeHtml(safeIntent(detail))}`,
  ];
  const caps = capabilityLabels(detail.capabilities);
  if (caps.length) lines.push(`🧩 ${t("permission.capabilities")}: ${escapeHtml(caps.join(", "))}`);
  if (detail.cwd) lines.push(`📂 ${t("permission.cwd")}: <code>${escapeHtml(detail.cwd)}</code>`);
  if (detail.recommendation.reason) {
    lines.push(`📝 ${escapeHtml(t("permission.reason"))}: ${escapeHtml(truncateEnd(detail.recommendation.reason, 500))}`);
  }
  if (detail.capabilityReasons?.length) {
    lines.push(
      `🔍 ${escapeHtml(t("permission.analysis_reasons", {
        reasons: truncateEnd([...new Set(detail.capabilityReasons)].slice(0, 4).join(" · "), 500),
      }))}`,
    );
  }
  lines.push(
    t("permission.local_decision", {
      decision: decisionBadge(detail.recommendation.decision),
      risk: `${risk.icon} ${escapeHtml(risk.label)}`,
    }),
  );
  const llm = llmBadge(detail, true);
  if (llm) lines.push(llm);
  if (detail.llmReason) {
    lines.push(`🧠 ${escapeHtml(t("permission.llm.reason", { reason: truncateEnd(detail.llmReason, 400) }))}`);
  }
  const auto = autoBlock(detail);
  if (auto) lines.push(auto);
  if (detail.blockedCapabilities?.length) {
    lines.push(
      `🚫 ${escapeHtml(t("permission.blocked_caps", { caps: capabilityLabels(detail.blockedCapabilities).join(", ") }))}`,
    );
    const hints = blockedHints(detail);
    if (hints.length) lines.push(`💡 ${escapeHtml(hints.join(" · "))}`);
  } else {
    const hints = blockedHints(detail);
    if (hints.length) lines.push(`💡 ${escapeHtml(hints.join(" · "))}`);
  }
  if (detail.commandHash) {
    lines.push(`🔑 ${t("permission.hash")}: <code>${escapeHtml(detail.commandHash.slice(0, 12))}</code>`);
  }
  return lines.join("\n");
}

export function buildPermissionDetails(
  pending: PendingPermission,
  context: CardContext,
  options: { canAnalyze: boolean; hasAdvisory?: boolean; decided?: boolean },
): { text: string; replyMarkup?: TelegramReplyMarkup } {
  const header = [
    `<b>📄 ${escapeHtml(t("permission.details_title"))}</b> · <code>${escapeHtml(nowTime())}</code>`,
    compactContext(context),
    `🆔 ${t("common.session")}: <code>${escapeHtml(pending.sessionID)}</code>`,
    `🆔 ${escapeHtml(
      t(
        options.decided ? "permission.decision_id" : "permission.id_telegram",
        { id: pending.token },
      ),
    )}`,
    `🧾 ${escapeHtml(t("permission.requests_included", { count: pending.requestIDs.length }))}`,
    `<i>${escapeHtml(t(options.decided ? "permission.decided_hint" : "permission.details_hint"))}</i>`,
  ];
  const sections = pending.details.map((detail, index) =>
    detailSection(detail, index, pending.details.length),
  );

  const rows: Button[][] = [];
  const visible = Math.min(pending.details.length, 3);
  for (let index = 0; index < visible; index++) {
    rows.push([
      {
        text: `🔎 ${index + 1}`,
        callback_data: actionData.permissionCommand(pending.token, index),
      },
      {
        text: `🧭 ${index + 1}`,
        callback_data: actionData.permissionLocal(pending.token, index),
      },
      {
        text: `🧠 ${index + 1}`,
        callback_data: actionData.permissionLlm(pending.token, index),
      },
    ]);
  }
  const decisions: Button[] = [
    { text: t("permission.decision.once"), callback_data: actionData.permission(pending.token, "once") },
  ];
  if (pending.alwaysSafe) {
    decisions.push({
      text: t("permission.decision.always"),
      callback_data: actionData.permission(pending.token, "always"),
    });
  }
  decisions.push({
    text: t("permission.decision.reject"),
    callback_data: actionData.permission(pending.token, "reject"),
  });
  if (!options.decided) rows.push(decisions);
  if (options.canAnalyze) {
    rows.push([
      {
        text: options.hasAdvisory ? t("common.button.reanalyze") : t("common.button.analyze"),
        callback_data: actionData.analyze(pending.token),
      },
      {
        text: t("common.button.status"),
        callback_data: actionData.dashboardDetails(pending.sessionID),
      },
    ]);
  } else {
    rows.push([
      {
        text: t("common.button.status"),
        callback_data: actionData.dashboardDetails(pending.sessionID),
      },
    ]);
  }

  return {
    text: `${header.join("\n")}\n\n${sections.join("\n\n")}`,
    replyMarkup: { inline_keyboard: rows },
  };
}

function detailAt(pending: PendingPermission, index: number): PendingPermissionDetail | null {
  return pending.details[index] || pending.details[0] || null;
}

function navigationRows(
  pending: PendingPermission,
  index: number,
  current: "command" | "local" | "llm",
): Button[][] {
  const row: Button[] = [
    {
      text: t("common.button.back_details"),
      callback_data: actionData.permissionDetails(pending.token),
    },
  ];
  if (current !== "command") {
    row.push({
      text: t("common.button.command"),
      callback_data: actionData.permissionCommand(pending.token, index),
    });
  }
  if (current !== "local") {
    row.push({
      text: t("common.button.local"),
      callback_data: actionData.permissionLocal(pending.token, index),
    });
  }
  if (current !== "llm") {
    row.push({
      text: t("common.button.llm"),
      callback_data: actionData.permissionLlm(pending.token, index),
    });
  }
  return [
    row,
    [
      {
        text: t("common.button.status"),
        callback_data: actionData.dashboardDetails(pending.sessionID),
      },
    ],
  ];
}

export function buildPermissionCommand(
  pending: PendingPermission,
  index: number,
  context: CardContext,
  options: { canAnalyze?: boolean } = {},
): { text: string; replyMarkup?: TelegramReplyMarkup } | null {
  const detail = detailAt(pending, index);
  if (!detail) return null;
  const risk = detailRisk(detail);
  const command = truncateEnd(detail.command || t("common.unavailable"), 3000);
  const lines = [
    `<b>🔎 ${escapeHtml(t("permission.command_title"))}</b> · <code>${escapeHtml(nowTime())}</code>`,
    compactContext(context),
    `${t("permission.intent_label")}: ${escapeHtml(safeIntent(detail))}`,
    `${t("permission.local_short")}: ${decisionBadge(detail.recommendation.decision)} · ${risk.icon} ${escapeHtml(risk.label)}`,
    detail.cwd ? `📂 ${t("permission.cwd")}: <code>${escapeHtml(detail.cwd)}</code>` : "",
    `<i>${escapeHtml(t("permission.command_hint"))}</i>`,
    `<pre>${escapeHtml(command)}</pre>`,
    detail.integrity?.truncated
      ? `⚠️ ${escapeHtml(t("permission.command_truncated"))}`
      : "",
    `🔑 ${t("permission.hash")}: <code>${escapeHtml(detail.commandHash || t("common.unavailable"))}</code>`,
  ].filter(Boolean);
  const rows = navigationRows(pending, index, "command");
  if (options.canAnalyze) {
    rows.unshift([
      {
        text: t("common.button.analyze"),
        callback_data: actionData.analyze(pending.token),
      },
    ]);
  }
  return {
    text: lines.join("\n"),
    replyMarkup: { inline_keyboard: rows },
  };
}

export function buildPermissionLocalAnalysis(
  pending: PendingPermission,
  index: number,
  context: CardContext,
): { text: string; replyMarkup?: TelegramReplyMarkup } | null {
  const detail = detailAt(pending, index);
  if (!detail) return null;
  const risk = detailRisk(detail);
  const lines: string[] = [
    `<b>🧭 ${escapeHtml(t("permission.local_title"))}</b> · <code>${escapeHtml(nowTime())}</code>`,
    compactContext(context),
    `${t("permission.intent_label")}: ${escapeHtml(safeIntent(detail))}`,
    `${t("permission.risk")}: ${risk.icon} ${escapeHtml(risk.label)}`,
    `${t("permission.recommendation")}: ${decisionBadge(detail.recommendation.decision)}`,
  ];
  if (detail.recommendation.reason) {
    lines.push(`📝 ${escapeHtml(t("permission.reason"))}: ${escapeHtml(truncateEnd(detail.recommendation.reason, 700))}`);
  }
  const caps = capabilityLabels(detail.capabilities);
  if (caps.length) lines.push(`🧩 ${t("permission.capabilities")}: ${escapeHtml(caps.join(", "))}`);
  if (detail.objectives?.length) {
    lines.push(`🎯 ${t("permission.objectives")}: ${escapeHtml(detail.objectives.slice(0, 6).join(" · "))}`);
  }
  if (detail.capabilityReasons?.length) {
    lines.push(
      `🔍 ${escapeHtml(t("permission.analysis_reasons", {
        reasons: truncateEnd([...new Set(detail.capabilityReasons)].slice(0, 6).join(" · "), 900),
      }))}`,
    );
  }
  if (detail.blockedCapabilities?.length) {
    lines.push(
      `🚫 ${escapeHtml(t("permission.blocked_caps", { caps: capabilityLabels(detail.blockedCapabilities).join(", ") }))}`,
    );
    const hints = blockedHints(detail);
    if (hints.length) lines.push(`💡 ${escapeHtml(hints.join(" · "))}`);
  } else {
    const hints = blockedHints(detail);
    if (hints.length) lines.push(`💡 ${escapeHtml(hints.join(" · "))}`);
  }
  if (detail.autoReason) {
    lines.push(`🛡️ ${escapeHtml(t("permission.why_not_auto"))}: ${escapeHtml(truncateEnd(detail.autoReason, 700))}`);
  }
  if (detail.commandHash) {
    lines.push(`🔑 ${t("permission.hash")}: <code>${escapeHtml(detail.commandHash)}</code>`);
  }
  return {
    text: lines.join("\n"),
    replyMarkup: { inline_keyboard: navigationRows(pending, index, "local") },
  };
}

export function buildPermissionLlmAnalysis(
  pending: PendingPermission,
  index: number,
  context: CardContext,
): { text: string; replyMarkup?: TelegramReplyMarkup } | null {
  const detail = detailAt(pending, index);
  if (!detail) return null;
  const decision =
    detail.llmDecision === "approve"
      ? `✅ ${t("permission.llm.approve")}`
      : detail.llmDecision === "deny"
        ? `🚫 ${t("permission.llm.deny")}`
        : detail.llmDecision === "ambiguous"
          ? `❔ ${t("permission.llm.ambiguous")}`
          : t("common.unavailable");
  const confidence =
    typeof detail.llmConfidence === "number"
      ? ` · ${Math.round(detail.llmConfidence * 100)}%`
      : "";
  const lines: string[] = [
    `<b>🧠 ${escapeHtml(t("permission.llm_title"))}</b> · <code>${escapeHtml(nowTime())}</code>`,
    compactContext(context),
    detail.llmModel ? `🤖 ${escapeHtml(detail.llmModel)}` : "",
    `${t("permission.intent_label")}: ${escapeHtml(safeIntent(detail))}`,
    `${t("permission.llm_short")}: ${decision}${confidence}`,
  ].filter(Boolean);
  if (detail.llmCapabilities?.length) {
    lines.push(
      `🧩 ${t("permission.capabilities")}: ${escapeHtml(capabilityLabels(detail.llmCapabilities).join(", "))}`,
    );
  }
  if (detail.llmReason) {
    lines.push(`📝 ${escapeHtml(t("permission.llm.reason", {
      reason: truncateEnd(detail.llmReason, 1400),
    }))}`);
  }
  lines.push(
    detail.llmStatus === "pending"
      ? `⏳ ${escapeHtml(t("permission.llm.pending"))}`
      : detail.llmStatus === "unavailable"
        ? `ℹ️ ${escapeHtml(t("permission.llm.unavailable"))}`
        : detail.llmStatus === "failed"
          ? `⚠️ ${escapeHtml(t("permission.llm.failed"))}`
          : "",
  );
  return {
    text: lines.filter(Boolean).join("\n"),
    replyMarkup: { inline_keyboard: navigationRows(pending, index, "llm") },
  };
}

export function buildPermissionDecisionCard(
  pending: PendingPermission,
  decision: "once" | "always" | "reject",
  ok: boolean,
  context: CardContext,
  durationMs?: number,
  detailIDs: readonly string[] = [],
  options: { canAnalyze?: boolean } = {},
): { text: string; replyMarkup?: TelegramReplyMarkup } {
  const title = !ok
    ? t("permission.decision.failed_title")
    : decision === "reject"
      ? t("permission.decision.rejected")
      : t("permission.decision.approved");
  const duration =
    durationMs && durationMs > 0 ? `${Math.max(1, Math.round(durationMs / 1000))} s` : "";
  const lines = [
    cardTitle(title, nowTime()),
    compactContext(context),
    `🧾 ${escapeHtml(t("permission.decision.summary", {
      count: pending.requestIDs.length,
      duration: duration || t("common.now"),
    }))}`,
  ];
  const rows: Button[][] = [];
  const ids = detailIDs.filter(Boolean);
  for (let index = 0; index < ids.length; index++) {
    const id = ids[index]!;
    const suffix = ids.length > 1 ? ` ${index + 1}` : "";
    const row: Button[] = [
      {
        text: `${t("common.button.details")}${suffix}`,
        callback_data: actionData.permissionDetails(id),
      },
      {
        text: `${t("common.button.command")}${suffix}`,
        callback_data: actionData.permissionCommand(id, 0),
      },
    ];
    if (options.canAnalyze) {
      row.push({
        text: `${t("common.button.reanalyze")}${suffix}`,
        callback_data: actionData.analyze(id),
      });
    }
    rows.push(row);
  }
  rows.push([
    {
      text: t("common.button.status"),
      callback_data: actionData.dashboardDetails(pending.sessionID),
    },
    {
      text: t("common.button.pending"),
      callback_data: actionData.dashboardPending(),
    },
    {
      text: t("common.button.audit"),
      callback_data: actionData.dashboardAuto(pending.sessionID),
    },
  ]);
  return {
    text: joinCard(lines),
    replyMarkup: { inline_keyboard: rows },
  };
}

export function buildAutoApprovedCard(
  pending: PendingPermission,
  context: CardContext,
  options: { canAnalyze: boolean; recordID?: string; detailID?: string },
): { text: string; replyMarkup?: TelegramReplyMarkup } {
  const first = pending.details[0];
  const risk = first ? detailRisk(first) : { icon: "⚪", label: t("permission.risk.unknown") };
  const lines = [
    cardTitle(`🛡️ ${t("permission.auto_approved_title")}`, nowTime()),
    compactContext(context),
    first ? `${t("permission.intent_label")}: ${escapeHtml(safeIntent(first))}` : "",
    first
      ? `${risk.icon} ${escapeHtml(risk.label)} · ${decisionBadge(first.recommendation.decision)}`
      : "",
    `<i>${escapeHtml(t("permission.auto_approved_note"))}</i>`,
  ];
  const rows: Button[][] = [];
  if (options.detailID) {
    const detailRow: Button[] = [
      {
        text: t("common.button.details"),
        callback_data: actionData.permissionDetails(options.detailID),
      },
      {
        text: t("common.button.command"),
        callback_data: actionData.permissionCommand(options.detailID, 0),
      },
    ];
    if (options.canAnalyze) {
      detailRow.push({
        text: t("common.button.reanalyze"),
        callback_data: actionData.analyze(options.detailID),
      });
    }
    rows.push(detailRow);
    rows.push([
      {
        text: t("common.button.status"),
        callback_data: actionData.dashboardDetails(pending.sessionID),
      },
    ]);
  } else if (options.recordID) {
    rows.push([
      {
        text: t("common.button.details"),
        callback_data: actionData.autoApprovalDetail(options.recordID),
      },
      {
        text: t("common.button.status"),
        callback_data: actionData.dashboardDetails(pending.sessionID),
      },
    ]);
  } else {
    rows.push([
      {
        text: t("common.button.status"),
        callback_data: actionData.dashboardDetails(pending.sessionID),
      },
    ]);
  }
  return { text: joinCard(lines), replyMarkup: { inline_keyboard: rows } };
}

/** Resumen de una línea para logs, sin comando completo. */
export function permissionSummaryForLog(pending: PendingPermission): string {
  return oneLine(pending.details.map((detail) => safeIntent(detail)).join(" · "), 200);
}
