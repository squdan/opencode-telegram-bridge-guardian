/*
 * Configuración, variables de entorno y credenciales.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * `parseConfig` es puro: recibe un entorno y devuelve una configuración
 * validada. `resetConfig` permite que los tests reconstruyan la configuración
 * sin depender del orden de importación de módulos.
 */

import {
  CONFIG_SCHEMA,
  type ConfigEntry,
  type ConfigFromSchema,
} from "./config-schema";

export type { LogLevel } from "./config-schema";

function readEntry(env: NodeJS.ProcessEnv, entry: ConfigEntry): unknown {
  const raw = env[entry.env];
  switch (entry.kind) {
    case "boolean": {
      if (raw === undefined || raw.trim() === "") return entry.default;
      return /^(1|true|yes|on)$/i.test(raw.trim());
    }
    case "integer": {
      if (raw === undefined || raw.trim() === "") return entry.default;
      const value = Number.parseInt(raw.trim(), 10);
      return Number.isFinite(value)
        ? Math.min(entry.max, Math.max(entry.min, value))
        : entry.default;
    }
    case "percent": {
      if (raw === undefined || raw.trim() === "") return entry.default;
      const normalized = raw.trim().replace(/%/g, "");
      const parsed = Number(normalized);
      if (!Number.isFinite(parsed)) return entry.default;
      // Acepta tanto 85 como 0.85 para evitar una configuración silenciosa a 0.
      const percent = parsed > 0 && parsed <= 1 ? parsed * 100 : parsed;
      return Math.min(entry.max, Math.max(entry.min, Math.round(percent)));
    }
    case "loglevel": {
      const value = String(raw ?? entry.default).trim().toLowerCase();
      return value === "debug" || value === "info" || value === "warn" || value === "error"
        ? value
        : entry.default;
    }
    case "string": {
      const value = raw === undefined ? entry.default : raw.trim();
      const normalized = value || entry.default;
      return entry.lower ? normalized.toLowerCase() : normalized;
    }
  }
}

function parseSchema(env: NodeJS.ProcessEnv): ConfigFromSchema {
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(CONFIG_SCHEMA)) {
    result[key] = readEntry(env, entry as ConfigEntry);
  }
  return result as ConfigFromSchema;
}

export type PluginConfig = ConfigFromSchema & {
  TELEGRAM_SAFE_MSG_LIMIT: number;
  PROGRESS_MIN_CHARS: number;
  PROGRESS_MAX_CHARS: number;
  START_NOTICE_FALLBACK_MS: number;
  POLLING_TIMEOUT_SECONDS: number;
  HTTP_TIMEOUT_MS: number;
  LOCK_HEARTBEAT_MS: number;
  LOCK_RETRY_MS: number;
  PENDING_PERMISSION_TTL_MS: number;
};

export function parseConfig(env: NodeJS.ProcessEnv = process.env): PluginConfig {
  return {
    ...parseSchema(env),
    // Constantes internas que no se configuran por entorno.
    TELEGRAM_SAFE_MSG_LIMIT: 3800,
    PROGRESS_MIN_CHARS: 24,
    PROGRESS_MAX_CHARS: 12000,
    START_NOTICE_FALLBACK_MS: 2500,
    POLLING_TIMEOUT_SECONDS: 25,
    HTTP_TIMEOUT_MS: 35000,
    LOCK_HEARTBEAT_MS: 10000,
    LOCK_RETRY_MS: 5000,
    PENDING_PERMISSION_TTL_MS: 20 * 60 * 1000,
  };
}

export let CONFIG: PluginConfig = parseConfig(process.env);

export let TELEGRAM_BOT_TOKEN = "";
export let TELEGRAM_CHAT_ID = "";
export let TELEGRAM_ALLOWED_USER_IDS = new Set<string>();

function loadCredentials(env: NodeJS.ProcessEnv): void {
  TELEGRAM_BOT_TOKEN = (env.TELEGRAM_BOT_TOKEN || "").trim();
  TELEGRAM_CHAT_ID = (env.TELEGRAM_CHAT_ID || "").trim();
  TELEGRAM_ALLOWED_USER_IDS = new Set(
    (env.TELEGRAM_ALLOWED_USER_IDS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
}

loadCredentials(process.env);

/**
 * Reconstruye la configuración y las credenciales. Pensado para tests y para
 * una futura recarga de preferencias no sensibles.
 */
export function resetConfig(env: NodeJS.ProcessEnv = process.env): PluginConfig {
  CONFIG = parseConfig(env);
  loadCredentials(env);
  return CONFIG;
}

// TELEGRAM_STATUS_ONLY se deja obsoleto: las notificaciones ahora se controlan
// individualmente con GUARDIAN_NOTIFY_ON_* y TELEGRAM_INCLUDE_*_TEXT.
