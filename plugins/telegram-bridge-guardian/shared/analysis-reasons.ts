/*
 * Localización de motivos del analizador.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Los hallazgos nuevos llevan un código estable (`ReasonCode`) y parámetros.
 * La presentación traduce el código; el texto original queda como respaldo
 * para los informes históricos y para el detalle en castellano. Los informes
 * antiguos que solo contienen texto pasan por las reglas heredadas.
 */
import { getLocale, t, type I18nKey } from "./i18n/index";

export type LocalizableReason =
  | string
  | {
      code?: string;
      params?: Record<string, string>;
      fallback?: string;
    };

type Rule = {
  pattern: RegExp;
  key: I18nKey;
};

const RULES: Rule[] = [
  { pattern: /^lectura \((.+)\)$/, key: "analysis.reason.read" },
  { pattern: /^escritura \((.+)\)$/, key: "analysis.reason.write" },
  { pattern: /^borrado \((.+)\)$/, key: "analysis.reason.delete" },
  { pattern: /^metadatos \((.+)\)$/, key: "analysis.reason.meta" },
  { pattern: /^fuera del workspace \((.+)\)$/, key: "analysis.reason.outside" },
  { pattern: /^ruta sensible \((.+)\)$/, key: "analysis.reason.secret" },
  { pattern: /^define una variable de entorno \((.+)\)$/, key: "analysis.reason.env" },
  { pattern: /^lectura de (.+)$/, key: "analysis.reason.read_of" },
];

function localizeLegacy(reason: string): string {
  const trimmed = String(reason || "").trim();
  if (!trimmed) return reason;
  for (const rule of RULES) {
    const match = trimmed.match(rule.pattern);
    if (match?.[1]) {
      return t(rule.key, { target: match[1] });
    }
  }
  return reason;
}

export function localizeAnalysisReason(reason: LocalizableReason): string {
  if (typeof reason === "string") return localizeLegacy(reason);
  if (!reason) return "";
  const code = String(reason.code || "").trim();
  if (code) {
    const key = `reason.${code}` as I18nKey;
    if (getLocale() === "es" && reason.fallback) return localizeLegacy(reason.fallback);
    const params: Record<string, string> = { ...(reason.params || {}) };
    if (params.target === undefined && reason.fallback) {
      const match = reason.fallback.match(/\(([^()]*)\)\s*$/);
      if (match?.[1]) params.target = match[1].trim();
    }
    if (params.detail === undefined && reason.fallback) params.detail = reason.fallback;
    const translated = t(key, params);
    if (translated !== key) return translated;
  }
  return reason.fallback ? localizeLegacy(reason.fallback) : "";
}
