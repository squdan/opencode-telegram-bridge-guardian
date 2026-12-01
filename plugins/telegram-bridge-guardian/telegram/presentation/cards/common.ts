/*
 * Piezas comunes de las tarjetas de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { t } from "../../../shared/i18n/index";
import { formatDateTime } from "../../../shared/i18n/index";
import { escapeHtml, truncateEnd } from "../render";

export type CardContext = {
  project: string;
  branch: string;
  model: string;
  agent: string;
};

export function compactContext(context: CardContext): string {
  const parts = [context.project, context.branch, context.model, context.agent]
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .map((value) => escapeHtml(value));
  return parts.length ? parts.join(" · ") : t("common.unknown");
}

export function cardTitle(title: string, time?: string): string {
  const suffix = time ? ` · <code>${escapeHtml(time)}</code>` : "";
  return `<b>${escapeHtml(title)}</b>${suffix}`;
}

export function nowTime(): string {
  return formatDateTime(new Date());
}

export function shortTitle(value: string | undefined, max = 90): string {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return truncateEnd(text, max);
}

export function section(title: string, body: string): string {
  return `<b>${escapeHtml(title)}</b>\n${body}`;
}
