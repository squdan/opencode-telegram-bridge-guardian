/*
 * Formato de mensajes y paneles de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { CONFIG, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID } from "../shared/config";
import {
  effectiveTimeZone,
  formatMoney,
  formatNumber,
  getLocale,
  getLocaleSource,
  t,
} from "../shared/i18n/index";
import { applicationLogDirectory } from "../shared/logger";
import { formatDateForLocale } from "../shared/time";
import type { PluginServices } from "../kernel/plugin-services";
import type { SessionState } from "../opencode/types";
import {
  availableChannels,
  availableRuntimes,
  selectedChannelID,
  selectedRuntimeID,
} from "../kernel/adapter-registry";

type SessionStateHelpers = {
  getActiveSessionID: () => string;
  displayAgent: (value: string) => string;
};

export function createTelegramFormatting(services: PluginServices, state: SessionStateHelpers) {
  function usageFooter(session: SessionState): string {
    if (!session.usageKnown) return "";
    const lines: string[] = [];
    if (session.inputTokens || session.outputTokens) {
      lines.push(
        t("format.usage_tokens", {
          input: formatNumber(session.inputTokens),
          output: formatNumber(session.outputTokens),
        }),
      );
    }
    if (session.totalCost > 0)
      lines.push(t("format.usage_cost", { cost: formatMoney(session.totalCost) }));
    return lines.length ? `\n\n───\n${lines.join("\n")}` : "";
  }

  function header(
    title: string,
    sessionID = "",
    overrides: { model?: string; agent?: string; usage?: boolean } = {},
  ): string {
    const effectiveSessionID = sessionID || state.getActiveSessionID();
    const session = effectiveSessionID
      ? services.sessionStatesByID.get(effectiveSessionID)
      : undefined;
    const branch = session?.branchName || services.currentGitBranch;
    const model =
      overrides.model ||
      (session ? session.modelName || t("format.model_pending") : t("format.model_by_session"));
    const agent = overrides.agent
      ? state.displayAgent(overrides.agent) || overrides.agent
      : session
        ? state.displayAgent(session.agentName) || t("format.agent_pending")
        : t("format.agent_by_session");
    const branchLabel = branch ? `🌿 ${branch}` : `🌿 ${t("format.no_git")}`;
    const metadata = session && overrides.usage !== false ? usageFooter(session) : "";
    const label = session?.projectLabel || services.projectName;
    return `${title}\n📂 ${label} | ${branchLabel}\n🤖 ${model} | 🧭 ${agent}${metadata}`;
  }

  function formatSessionDate(value?: string): string {
    return formatDateForLocale(value);
  }

  function configStatusText(): string {
    const flag = (value: boolean) => t(value ? "config.on" : "config.off");
    const yesNo = (value: boolean) => t(value ? "config.configured" : "config.not_configured");
    const seconds = (value: number) => String(Math.round(value / 100) / 10);
    const locale = getLocale();
    const localeLabel = `${t(locale === "es" ? "language.button.es" : "language.button.en")} (${locale})`;
    const timeZone = effectiveTimeZone();
    const timeZoneValue = timeZone
      ? `${timeZone} (${t(CONFIG.TIMEZONE ? "config.timezone.env" : "config.timezone.system")})`
      : t("common.unavailable");
    const logDirectory = applicationLogDirectory();
    return [
      t("config.title"),
      "",
      t("config.section.environment"),
      t("config.locale", { value: localeLabel }),
      t("config.locale_source", {
        value: t(`config.source.${getLocaleSource()}` as any),
      }),
      t("config.timezone", { value: timeZoneValue }),
      t("config.version", { value: services.versionLabel?.() || t("common.unavailable") }),
      t("config.workspace", { value: services.workspaceRoot }),
      "",
      t("config.section.adapters"),
      t("config.channel", {
        value: `${selectedChannelID()} · ${t("config.available")}: ${availableChannels().join(", ")}`,
      }),
      t("config.runtime", {
        value: `${selectedRuntimeID()} · ${t("config.available")}: ${availableRuntimes().join(", ")}`,
      }),
      "",
      t("config.section.notifications"),
      t("config.notify.connect", { value: flag(CONFIG.NOTIFY_ON_CONNECT) }),
      t("config.notify.start", { value: flag(CONFIG.NOTIFY_ON_START) }),
      t("config.notify.subagent_start", {
        value: flag(CONFIG.NOTIFY_ON_SUBAGENT_START),
      }),
      t("config.notify.progress", { value: flag(CONFIG.NOTIFY_ON_PROGRESS) }),
      t("config.notify.progress_text", { value: flag(CONFIG.INCLUDE_PROGRESS_TEXT) }),
      t("config.notify.success", { value: flag(CONFIG.NOTIFY_ON_SUCCESS) }),
      t("config.notify.error", { value: flag(CONFIG.NOTIFY_ON_ERROR) }),
      t("config.notify.interrupt", { value: flag(CONFIG.NOTIFY_ON_INTERRUPT) }),
      t("config.notify.recoverable", { value: flag(CONFIG.NOTIFY_ON_RECOVERABLE_ERRORS) }),
      t("config.notify.tool_failures", { value: flag(CONFIG.NOTIFY_ON_TOOL_FAILURES) }),
      t("config.notify.shell", { value: flag(CONFIG.NOTIFY_ON_SHELL_ACTIVITY) }),
      t("config.notify.autoapprove", { value: flag(CONFIG.NOTIFY_ON_AUTO_APPROVE) }),
      t("config.notify.permissions", { value: flag(CONFIG.NOTIFY_ON_PERMISSIONS) }),
      t("config.notify.interactions", { value: flag(CONFIG.NOTIFY_ON_INTERACTIONS) }),
      t("config.notify.metadata", { value: flag(CONFIG.NOTIFY_ON_METADATA_WARNINGS) }),
      t("config.notify.model", { value: flag(CONFIG.NOTIFY_ON_MODEL_CHANGE) }),
      t("config.notify.agent", { value: flag(CONFIG.NOTIFY_ON_AGENT_CHANGE) }),
      t("config.notify.internal_errors", { value: flag(CONFIG.REPORT_INTERNAL_ERRORS) }),
      "",
      t("config.section.chat"),
      t("config.two_way", { value: flag(CONFIG.ENABLE_TWO_WAY_CHAT) }),
      t("config.dashboard", { value: flag(CONFIG.DASHBOARD_ENABLED) }),
      t("config.dashboard_pin", { value: flag(CONFIG.DASHBOARD_PIN) }),
      t("config.dashboard_update", { seconds: seconds(CONFIG.DASHBOARD_UPDATE_MS) }),
      "",
      t("config.section.permissions"),
      t("config.isolation", { value: flag(CONFIG.ENFORCE_WORKSPACE_ISOLATION) }),
      t("config.safe_paths", { count: services.safeRoots?.length || 0 }),
      t("config.toolchain_paths", { count: services.toolchainRoots?.length || 0 }),
      t("config.group_window", { seconds: seconds(CONFIG.PERMISSION_GROUP_WINDOW_MS) }),
      t("config.send_attempts", { count: CONFIG.PERMISSION_SEND_MAX_ATTEMPTS }),
      t("config.permission_timeout", { seconds: seconds(CONFIG.PERMISSION_TIMEOUT_MS) }),
      t("config.wide_unknown_confidence", {
        percent: CONFIG.WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT,
      }),
      t("config.autoapproval", {
        value: services.autoApproval?.statusLabel?.() || t("common.unavailable"),
      }),
      t("config.llm_analysis", {
        value: services.llmAnalysis?.canAnalyze?.()
          ? t("config.available")
          : t("config.unavailable"),
      }),
      t("config.llm_model", {
        value: services.autoApproval?.modelLabel?.() || t("common.unavailable"),
      }),
      "",
      t("config.section.diagnostics"),
      t("config.log_dir", { value: logDirectory || t("config.off") }),
      t("config.log_level", { value: CONFIG.LOG_LEVEL }),
      t("config.permission_report", {
        value:
          services.permissionReport?.directory?.() ||
          (CONFIG.PERMISSION_REPORT_DIR ? CONFIG.PERMISSION_REPORT_DIR : t("config.off")),
      }),
      t("config.diagnostics_hint"),
      "",
      t("config.section.credentials"),
      t("config.bot_token", { value: yesNo(Boolean(TELEGRAM_BOT_TOKEN)) }),
      t("config.chat_id", { value: yesNo(Boolean(TELEGRAM_CHAT_ID)) }),
      t("config.opencode_go", {
        value: yesNo(Boolean(services.llmAnalysis?.canAnalyze?.())),
      }),
      "",
      t("config.section.limits"),
      t("config.tool_input_max", { count: CONFIG.TOOL_INPUT_MAX_CHARS }),
      t("config.detail_max", { count: CONFIG.PERMISSION_DETAIL_MAX_CHARS }),
      t("config.sessions_listed", { count: CONFIG.MAX_LISTED_SESSIONS }),
      t("config.form_ttl", { minutes: Math.round(CONFIG.PENDING_FORM_TTL_MS / 60000) }),
      "",
      t("config.hint"),
    ].join("\n");
  }

  return {
    header,
    usageFooter,
    configStatusText,
    formatSessionDate,
  };
}
