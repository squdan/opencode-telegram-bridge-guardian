/*
 * Esquema declarativo de configuración.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Cada variable se declara una sola vez con tipo, valor por defecto, rango y
 * grupo. `parseConfig` deriva el parseo y `/config` puede agrupar por `group`.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";

export type ConfigGroup =
  | "adapters"
  | "notifications"
  | "chat"
  | "logging"
  | "delivery"
  | "permissions"
  | "sessions"
  | "dashboard";

type BaseEntry = { env: string; group: ConfigGroup };
type BooleanEntry = BaseEntry & { kind: "boolean"; default: boolean };
type IntegerEntry = BaseEntry & {
  kind: "integer";
  default: number;
  min: number;
  max: number;
};
type StringEntry = BaseEntry & { kind: "string"; default: string; lower?: boolean };
type LogLevelEntry = BaseEntry & { kind: "loglevel"; default: LogLevel };
type PercentEntry = BaseEntry & {
  kind: "percent";
  default: number;
  min: number;
  max: number;
};

export type ConfigEntry =
  | BooleanEntry
  | IntegerEntry
  | StringEntry
  | LogLevelEntry
  | PercentEntry;

export const CONFIG_SCHEMA = {
  GUARDIAN_CHANNEL: {
    kind: "string",
    env: "GUARDIAN_CHANNEL",
    default: "telegram",
    lower: true,
    group: "adapters",
  },
  GUARDIAN_RUNTIME: {
    kind: "string",
    env: "GUARDIAN_RUNTIME",
    default: "opencode",
    lower: true,
    group: "adapters",
  },

  NOTIFY_ON_CONNECT: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_CONNECT", default: true, group: "notifications" },
  NOTIFY_ON_START: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_START", default: true, group: "notifications" },
  NOTIFY_ON_SUBAGENT_START: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_SUBAGENT_START", default: false, group: "notifications" },
  NOTIFY_ON_PROGRESS: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_PROGRESS", default: false, group: "notifications" },
  NOTIFY_ON_SUCCESS: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_SUCCESS", default: true, group: "notifications" },
  NOTIFY_ON_ERROR: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_ERROR", default: true, group: "notifications" },
  NOTIFY_ON_INTERRUPT: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_INTERRUPT", default: true, group: "notifications" },
  NOTIFY_ON_RECOVERABLE_ERRORS: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_RECOVERABLE_ERRORS", default: true, group: "notifications" },
  NOTIFY_ON_TOOL_FAILURES: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_TOOL_FAILURES", default: false, group: "notifications" },
  NOTIFY_ON_SHELL_ACTIVITY: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_SHELL_ACTIVITY", default: false, group: "notifications" },
  NOTIFY_ON_AUTO_APPROVE: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_AUTO_APPROVE", default: false, group: "notifications" },
  NOTIFY_ON_PERMISSIONS: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_PERMISSIONS", default: true, group: "notifications" },
  NOTIFY_ON_INTERACTIONS: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_INTERACTIONS", default: true, group: "notifications" },
  NOTIFY_ON_METADATA_WARNINGS: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_METADATA_WARNINGS", default: true, group: "notifications" },
  NOTIFY_ON_MODEL_CHANGE: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_MODEL_CHANGE", default: true, group: "notifications" },
  NOTIFY_ON_AGENT_CHANGE: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_AGENT_CHANGE", default: true, group: "notifications" },
  REPORT_INTERNAL_ERRORS: { kind: "boolean", env: "GUARDIAN_NOTIFY_ON_INTERNAL_ERRORS", default: true, group: "notifications" },
  INCLUDE_PROGRESS_TEXT: { kind: "boolean", env: "GUARDIAN_INCLUDE_PROGRESS_TEXT", default: true, group: "notifications" },

  ENABLE_TWO_WAY_CHAT: { kind: "boolean", env: "TELEGRAM_ENABLE_TWO_WAY_CHAT", default: false, group: "chat" },
  LOG_LEVEL: { kind: "loglevel", env: "GUARDIAN_LOG_LEVEL", default: "error", group: "logging" },
  LOG_DIR: { kind: "string", env: "GUARDIAN_LOG_DIR", default: "", group: "logging" },
  LOCALE: { kind: "string", env: "GUARDIAN_LOCALE", default: "en", group: "chat" },
  TIMEZONE: { kind: "string", env: "GUARDIAN_TIMEZONE", default: "", group: "chat" },

  SUCCESS_SETTLE_MS: { kind: "integer", env: "GUARDIAN_SUCCESS_SETTLE_MS", default: 8000, min: 1000, max: 60000, group: "delivery" },
  COMPLETION_POLL_MS: { kind: "integer", env: "GUARDIAN_COMPLETION_POLL_MS", default: 3000, min: 1000, max: 30000, group: "delivery" },
  COMPLETION_WATCHDOG_MS: { kind: "integer", env: "GUARDIAN_COMPLETION_WATCHDOG_MS", default: 15000, min: 5000, max: 120000, group: "delivery" },
  SESSION_WAIT_TIMEOUT_MS: { kind: "integer", env: "GUARDIAN_SESSION_WAIT_TIMEOUT_MS", default: 30000, min: 1000, max: 300000, group: "delivery" },
  DELETE_WEBHOOK_ON_START: { kind: "boolean", env: "TELEGRAM_DELETE_WEBHOOK_ON_START", default: true, group: "delivery" },
  MAX_MESSAGE_AGE_SECONDS: { kind: "integer", env: "TELEGRAM_MAX_MESSAGE_AGE_SECONDS", default: 120, min: 0, max: 900, group: "delivery" },
  SINGLE_INSTANCE_LOCK: { kind: "boolean", env: "TELEGRAM_SINGLE_INSTANCE_LOCK", default: true, group: "delivery" },
  LOCK_STALE_MS: { kind: "integer", env: "TELEGRAM_LOCK_STALE_MS", default: 120000, min: 30000, max: 600000, group: "delivery" },
  CONFLICT_RETRY_MS: { kind: "integer", env: "TELEGRAM_CONFLICT_RETRY_MS", default: 60000, min: 10000, max: 600000, group: "delivery" },
  BOOTSTRAP_RETRY_MAX_MS: { kind: "integer", env: "TELEGRAM_BOOTSTRAP_RETRY_MAX_MS", default: 60000, min: 5000, max: 300000, group: "delivery" },

  PERMISSION_GROUP_WINDOW_MS: { kind: "integer", env: "GUARDIAN_PERMISSION_GROUP_WINDOW_MS", default: 1500, min: 250, max: 5000, group: "permissions" },
  PERMISSION_SEND_MAX_ATTEMPTS: { kind: "integer", env: "GUARDIAN_PERMISSION_SEND_MAX_ATTEMPTS", default: 5, min: 1, max: 20, group: "permissions" },
  PERMISSION_TIMEOUT_MS: { kind: "integer", env: "GUARDIAN_PERMISSION_TIMEOUT_MS", default: 10000, min: 1000, max: 60000, group: "permissions" },
  WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT: { kind: "percent", env: "GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT", default: 85, min: 80, max: 100, group: "permissions" },
  ENFORCE_WORKSPACE_ISOLATION: { kind: "boolean", env: "GUARDIAN_ENFORCE_WORKSPACE_ISOLATION", default: true, group: "permissions" },
  SAFE_PATHS: { kind: "string", env: "GUARDIAN_SAFE_PATHS", default: "", group: "permissions" },
  TOOLCHAIN_PATHS: { kind: "string", env: "GUARDIAN_TOOLCHAIN_PATHS", default: "", group: "permissions" },
  PERMISSION_REPORT_DIR: { kind: "string", env: "GUARDIAN_PERMISSION_REPORT_DIR", default: "", group: "permissions" },
  TOOL_INPUT_MAX_CHARS: { kind: "integer", env: "GUARDIAN_TOOL_INPUT_MAX_CHARS", default: 32000, min: 1000, max: 200000, group: "permissions" },
  TOOL_INPUT_FIELD_MAX_CHARS: { kind: "integer", env: "GUARDIAN_TOOL_INPUT_FIELD_MAX_CHARS", default: 32000, min: 1000, max: 200000, group: "permissions" },
  PERMISSION_DETAIL_MAX_CHARS: { kind: "integer", env: "GUARDIAN_PERMISSION_DETAIL_MAX_CHARS", default: 32000, min: 2000, max: 200000, group: "permissions" },
  PERMISSION_SAVE_PATTERN_MAX_CHARS: { kind: "integer", env: "GUARDIAN_PERMISSION_SAVE_PATTERN_MAX_CHARS", default: 1000, min: 100, max: 10000, group: "permissions" },
  PERMISSION_SAVE_PATTERNS_MAX: { kind: "integer", env: "GUARDIAN_PERMISSION_SAVE_PATTERNS_MAX", default: 100, min: 1, max: 500, group: "permissions" },
  PERMISSION_SAVE_PATTERNS_TOTAL_MAX_CHARS: { kind: "integer", env: "GUARDIAN_PERMISSION_SAVE_PATTERNS_TOTAL_MAX_CHARS", default: 32000, min: 1000, max: 200000, group: "permissions" },
  RECONCILE_TIMEOUT_MS: { kind: "integer", env: "GUARDIAN_RECONCILE_TIMEOUT_MS", default: 10000, min: 1000, max: 60000, group: "permissions" },
  RECONCILE_MAX_PAGES: { kind: "integer", env: "GUARDIAN_RECONCILE_MAX_PAGES", default: 2, min: 0, max: 20, group: "permissions" },
  PENDING_FORM_TTL_MS: { kind: "integer", env: "GUARDIAN_PENDING_FORM_TTL_MS", default: 1800000, min: 60000, max: 86400000, group: "sessions" },
  MAX_LISTED_SESSIONS: { kind: "integer", env: "GUARDIAN_MAX_LISTED_SESSIONS", default: 5, min: 1, max: 20, group: "sessions" },
  MAX_SESSION_LIST_PAGES: { kind: "integer", env: "GUARDIAN_MAX_SESSION_LIST_PAGES", default: 10, min: 1, max: 100, group: "sessions" },

  DASHBOARD_ENABLED: { kind: "boolean", env: "TELEGRAM_DASHBOARD_ENABLED", default: true, group: "dashboard" },
  DASHBOARD_PIN: { kind: "boolean", env: "TELEGRAM_DASHBOARD_PIN", default: true, group: "dashboard" },
  DASHBOARD_UPDATE_MS: { kind: "integer", env: "TELEGRAM_DASHBOARD_UPDATE_MS", default: 3000, min: 1000, max: 60000, group: "dashboard" },
  DASHBOARD_MAX_PINNED: { kind: "integer", env: "TELEGRAM_DASHBOARD_MAX_PINNED", default: 10, min: 1, max: 100, group: "dashboard" },
  DASHBOARD_HISTORY_LIMIT: { kind: "integer", env: "TELEGRAM_DASHBOARD_HISTORY_LIMIT", default: 50, min: 5, max: 500, group: "dashboard" },
  PENDING_REMINDER_MS: { kind: "integer", env: "GUARDIAN_PENDING_REMINDER_MS", default: 600000, min: 60000, max: 86400000, group: "dashboard" },
} as const satisfies Record<string, ConfigEntry>;

export type ConfigSchema = typeof CONFIG_SCHEMA;

type ValueOf<E> = E extends { kind: "boolean" }
  ? boolean
  : E extends { kind: "integer" }
    ? number
    : E extends { kind: "percent" }
      ? number
      : E extends { kind: "loglevel" }
        ? LogLevel
        : E extends { kind: "string" }
          ? string
          : never;

export type ConfigFromSchema = {
  [K in keyof ConfigSchema]: ValueOf<ConfigSchema[K]>;
};

export function schemaKeys(): Array<keyof ConfigSchema> {
  return Object.keys(CONFIG_SCHEMA) as Array<keyof ConfigSchema>;
}
