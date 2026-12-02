/*
 * Configuración opcional de OpenCode Go para análisis de permisos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Solo se activa si OPENCODE_API_KEY tiene valor. El resto de variables tienen
 * valores por defecto seguros.
 */
import { randomBytes } from "node:crypto";
import { resolvePluginVersion } from "../../shared/plugin-version";

function envString(name: string, fallback: string): string {
  const value = (process.env[name] || "").trim();
  return value || fallback;
}

function envNumber(name: string, fallback: number, min: number, max: number): number {
  const raw = (process.env[name] || "").trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function envBoolean(name: string, fallback: boolean): boolean {
  const raw = (process.env[name] || "").trim();
  if (!raw) return fallback;
  return /^(1|true|yes|on|sí|si)$/i.test(raw);
}

/** User-Agent por defecto alineado con la versión efectiva del plugin. */
export function defaultUserAgent(version: string): string {
  const normalized = version.trim();
  const effective = normalized && normalized !== "unknown" ? normalized : "1.0";
  return `opencode-telegram-bridge-guardian/${effective}`;
}

// Límite de salida máximo aceptado por el catálogo actual de OpenCode Go.
// Los valores configurados se capan contra `limit.output` del modelo elegido.
export const MAX_OUTPUT_TOKENS = 384000;

function envTokenBudget(name: string, fallback: number): number {
  const raw = (process.env[name] || "").trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return fallback;
  return Math.min(MAX_OUTPUT_TOKENS, Math.max(0, Math.trunc(value)));
}

/**
 * Resuelve el presupuesto de salida. `configured=0` significa «máximo del
 * modelo»; un valor positivo se respeta pero nunca supera el límite del
 * catálogo. Si no hay valor explícito y el catálogo no informa, se usa el
 * fallback.
 */
export function resolveMaxOutputTokens(
  configured: number,
  modelLimit: number,
  fallback: number,
): number {
  const limit =
    modelLimit > 0
      ? Math.min(MAX_OUTPUT_TOKENS, Math.trunc(modelLimit))
      : MAX_OUTPUT_TOKENS;
  if (configured > 0) return Math.min(Math.trunc(configured), limit);
  return modelLimit > 0 ? limit : Math.trunc(fallback);
}

const apiKey = (process.env.OPENCODE_API_KEY || "").trim();

export const OPEN_CODE_GO = {
  enabled: Boolean(apiKey),
  apiKey,
  model: (process.env.OPENCODE_MODEL || "").trim(),
  baseUrl: envString("OPENCODE_BASE_URL", "https://opencode.ai/inference/go/openai/v1"),
  modelsUrl: envString("OPENCODE_MODELS_URL", "https://opencode.ai/inference/go/v1/models"),
  sessionId: envString("OPENCODE_SESSION_ID", `ses_${randomBytes(24).toString("hex")}`),
  clientName: envString("OPENCODE_CLIENT_NAME", "opencode-telegram-bridge-guardian"),
  userAgent: envString("OPENCODE_USER_AGENT", defaultUserAgent(resolvePluginVersion())),
  // 0 = máximo de salida del modelo seleccionado (limit.output del catálogo).
  analysisMaxTokens: envTokenBudget("OPENCODE_ANALYSIS_MAX_TOKENS", 0),
  analysisTemperature: envNumber("OPENCODE_ANALYSIS_TEMPERATURE", 0.2, 0, 2),
  analysisTimeoutMs: envNumber("OPENCODE_ANALYSIS_TIMEOUT_MS", 120000, 5000, 600000),
  // La solicitud original de la sesión se usa como contexto de intención.
  // Puede haberse escrito en OpenCode, en Telegram o por API; no es un dato
  // específico de Telegram. 0 significa sin truncar.
  includeUserRequest: envBoolean("OPENCODE_LLM_INCLUDE_USER_REQUEST", true),
  userRequestMaxChars: envNumber("OPENCODE_LLM_USER_REQUEST_MAX_CHARS", 0, 0, 200000),
  // El turno anterior solo se envía tras un cambio plan→build. Se redacta y se
  // marca como contexto no confiable.
  includePreviousTurn: envBoolean("OPENCODE_LLM_INCLUDE_PREVIOUS_TURN", true),
  previousTurnMaxChars: envNumber("OPENCODE_LLM_PREVIOUS_TURN_MAX_CHARS", 12000, 0, 200000),
  // Tope conjunto para la solicitud actual + el turno anterior (petición y
  // plan). Deja margen de sobra para el comando analizado y la respuesta.
  // 0 = sin tope global; los topes por sección siguen aplicándose.
  contextMaxChars: envNumber("OPENCODE_LLM_CONTEXT_MAX_CHARS", 24000, 0, 200000),
  // 0 = máximo de salida del modelo seleccionado (limit.output del catálogo).
  autoApprovalMaxTokens: envTokenBudget("OPENCODE_AUTOAPPROVAL_MAX_TOKENS", 0),
  autoApprovalTemperature: envNumber("OPENCODE_AUTOAPPROVAL_TEMPERATURE", 0, 0, 2),
} as const;
