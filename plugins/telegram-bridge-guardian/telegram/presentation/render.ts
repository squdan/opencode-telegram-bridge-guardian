/*
 * Render seguro para Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Reglas:
 *  - Todo dato procedente de OpenCode, del LLM o del usuario se escapa antes
 *    de insertarlo en HTML.
 *  - Las tarjetas compactas usan HTML; los detalles largos se envían en texto
 *    plano para poder dividirlos sin romper etiquetas.
 *  - La redacción y el saneamiento bidi/zero-width se aplican una sola vez aquí
 *    y otra vez en el cliente, como defensa en profundidad.
 */
import { splitTelegramText } from "../text";
import { t, type I18nKey } from "../../shared/i18n/index";
import {
  escapeHtml,
  oneLine,
  sanitizeUserText,
  truncateEnd,
  truncateMiddle,
} from "../../shared/presentation-text";
export { escapeHtml, oneLine, sanitizeUserText, truncateEnd, truncateMiddle };
export { capabilityLabels } from "../../shared/capability-labels";

export const TELEGRAM_TEXT_LIMIT = 4096;
export const TELEGRAM_SAFE_TEXT_LIMIT = 3800;

export function bold(value: unknown): string {
  return `<b>${escapeHtml(value)}</b>`;
}

export function code(value: unknown): string {
  return `<code>${escapeHtml(value)}</code>`;
}

export function pre(value: unknown): string {
  return `<pre>${escapeHtml(value)}</pre>`;
}

export function quote(value: unknown): string {
  return `<blockquote>${escapeHtml(value)}</blockquote>`;
}

/**
 * Convierte el HTML de las tarjetas en texto plano para el fallback de Telegram.
 *
 * No es un saneador de HTML: el resultado se envía sin `parse_mode` y nunca se
 * inserta en HTML. Para construir HTML usa `escapeHtml`. La decodificación de
 * entidades es intencional para mostrar el texto original en el fallback.
 */
export function htmlToPlainText(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|blockquote|pre|code)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function splitForTelegram(text: string, limit = TELEGRAM_SAFE_TEXT_LIMIT): string[] {
  return splitTelegramText(text, limit);
}

export type RiskTone = "low" | "medium" | "high" | "critical" | "unknown";

export function riskTone(risk: string | undefined): RiskTone {
  switch ((risk || "").trim().toLowerCase()) {
    case "bajo":
    case "low":
      return "low";
    case "medio":
    case "medium":
      return "medium";
    case "alto":
    case "high":
      return "high";
    case "crítico":
    case "critico":
    case "critical":
      return "critical";
    default:
      return "unknown";
  }
}

export function riskIcon(tone: RiskTone): string {
  switch (tone) {
    case "low":
      return "🟢";
    case "medium":
      return "🟡";
    case "high":
      return "🔴";
    case "critical":
      return "🟣";
    default:
      return "⚪";
  }
}

export function riskLabel(tone: RiskTone): string {
  return t(`permission.risk.${tone}` as I18nKey);
}

export function recommendationLabel(decision: "always" | "once" | "deny" | string): string {
  const key =
    decision === "always"
      ? "permission.recommendation.always"
      : decision === "deny"
        ? "permission.recommendation.deny"
        : "permission.recommendation.once";
  return t(key);
}

/** Recomendación con icono, para tarjetas y vistas de detalle. */
export function decisionBadge(decision: "always" | "once" | "deny" | string): string {
  if (decision === "always") return `♾️ ${t("permission.recommendation.always")}`;
  if (decision === "deny") return `🚫 ${t("permission.recommendation.deny")}`;
  return `✅ ${t("permission.recommendation.once")}`;
}

/** Construye el texto final de una tarjeta compacta. */
export function joinCard(lines: readonly (string | false | null | undefined)[]): string {
  return lines.filter((line): line is string => Boolean(line)).join("\n");
}
