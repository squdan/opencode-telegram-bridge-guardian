/*
 * Motor de traducciones del plugin.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La locale canónica es `es`; `en` debe tener exactamente las mismas claves.
 * Las claves son semánticas para que el texto pueda cambiar sin tocar código.
 */
import { CONFIG } from "../config";
import { en } from "./en";
import { es, type I18nKey } from "./es";

export type { I18nKey };

export type Locale = "es" | "en";
export type LocaleSource = "env" | "manual" | "telegram" | "default";

const DICTIONARIES: Record<Locale, Record<I18nKey, string>> = { es, en };

export function resolveLocale(value: string | undefined | null): Locale {
  const base = String(value || "")
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
  return base === "es" ? "es" : "en";
}

// El idioma por defecto es inglés. Solo se considera una elección manual si el
// operador lo fijó por entorno; en ese caso no se pisa con el idioma de
// Telegram. Un cambio desde el chat también pasa a ser manual.
let manualLocale = Boolean(process.env.GUARDIAN_LOCALE?.trim());
let currentLocale: Locale = resolveLocale(CONFIG.LOCALE || "en");
let localeSource: LocaleSource = manualLocale ? "env" : "default";

export function setLocale(locale: string | undefined | null, manual = false): Locale {
  currentLocale = resolveLocale(locale);
  if (manual) {
    manualLocale = true;
    localeSource = "manual";
  }
  return currentLocale;
}

/** Vuelve al modo automático: el próximo update del cliente decidirá. */
export function setLocaleAuto(fallback: string | undefined | null = "en"): Locale {
  manualLocale = false;
  currentLocale = resolveLocale(fallback);
  localeSource = "default";
  return currentLocale;
}

export function isManualLocale(): boolean {
  return manualLocale;
}

export function getLocaleSource(): LocaleSource {
  return localeSource;
}

/** Solo para tests: restablece locale, origen y el flag manual. */
export function resetLocaleForTests(
  locale: string | undefined | null = "en",
  manual = false,
): Locale {
  currentLocale = resolveLocale(locale);
  manualLocale = manual;
  localeSource = manual ? "manual" : "default";
  return currentLocale;
}

/**
 * Aplica el idioma configurado en el cliente de Telegram. Solo actúa si el
 * usuario no ha elegido idioma explícitamente por entorno o por el chat.
 */
export function applyTelegramLanguage(languageCode: string | undefined | null): Locale {
  if (manualLocale) return currentLocale;
  const base = String(languageCode || "")
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
  if (base !== "es" && base !== "en") return currentLocale;
  currentLocale = base;
  localeSource = "telegram";
  return currentLocale;
}

export function getLocale(): Locale {
  return currentLocale;
}

export type I18nParams = Record<string, string | number | boolean | null | undefined>;

function interpolate(template: string, params: I18nParams | undefined): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined || value === null ? match : String(value);
  });
}

/**
 * Traduce una clave. Si no existe en la locale activa se usa `es`; si tampoco
 * existe, se devuelve la propia clave para que el fallo sea visible en tests.
 */
export function t(key: I18nKey, params?: I18nParams, locale?: Locale): string {
  const dictionary = DICTIONARIES[locale || currentLocale] || es;
  const template = dictionary[key] ?? es[key] ?? key;
  return interpolate(template, params);
}

/** Traduce una descripción de comando (misma tabla de claves). */
export function commandDescription(key: I18nKey): string {
  return t(key);
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const timeFormatters = new Map<string, Intl.DateTimeFormat>();
const numberFormatters = new Map<string, Intl.NumberFormat>();
const moneyFormatters = new Map<string, Intl.NumberFormat>();

function dateFormatter(timeZone: string): Intl.DateTimeFormat {
  const cacheKey = `${currentLocale}:${timeZone || "system"}`;
  const cached = dateFormatters.get(cacheKey);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat(currentLocale, {
    dateStyle: "short",
    timeStyle: "short",
    ...(timeZone ? { timeZone } : {}),
  });
  dateFormatters.set(cacheKey, formatter);
  return formatter;
}

/** Zona horaria efectiva: la configurada o la del sistema. */
export function effectiveTimeZone(): string {
  if (CONFIG.TIMEZONE) return CONFIG.TIMEZONE;
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

/** Formatea una fecha ISO/número con la locale y zona activas. */
export function formatDateTime(value?: string | number | Date): string {
  if (value === undefined || value === null || value === "") {
    return t("common.unavailable");
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return t("common.unavailable");
  try {
    return dateFormatter(CONFIG.TIMEZONE).format(date);
  } catch {
    return date.toISOString();
  }
}

/** Hora corta con la zona horaria efectiva del plugin. */
export function formatTime(value?: string | number | Date): string {
  if (value === undefined || value === null || value === "") {
    return t("common.unavailable");
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return t("common.unavailable");
  const timeZone = CONFIG.TIMEZONE || "";
  const cacheKey = `${currentLocale}:${timeZone || "system"}`;
  try {
    let formatter = timeFormatters.get(cacheKey);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat(currentLocale, {
        hour: "2-digit",
        minute: "2-digit",
        ...(timeZone ? { timeZone } : {}),
      });
      timeFormatters.set(cacheKey, formatter);
    }
    return formatter.format(date);
  } catch {
    return date.toISOString();
  }
}

export function formatNumber(value: number): string {
  try {
    let formatter = numberFormatters.get(currentLocale);
    if (!formatter) {
      formatter = new Intl.NumberFormat(currentLocale);
      numberFormatters.set(currentLocale, formatter);
    }
    return formatter.format(value);
  } catch {
    return String(value);
  }
}

export function formatPercent(value: number): string {
  return `${Math.round(value)}%`;
}

/** Importe en dólares, la unidad que informa OpenCode. */
export function formatMoney(value: number): string {
  try {
    let formatter = moneyFormatters.get(currentLocale);
    if (!formatter) {
      formatter = new Intl.NumberFormat(currentLocale, {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 4,
      });
      moneyFormatters.set(currentLocale, formatter);
    }
    return formatter.format(value);
  } catch {
    return `$${value.toFixed(4)}`;
  }
}

export function formatList(items: readonly string[]): string {
  const clean = items.filter((item) => Boolean(item));
  if (!clean.length) return t("common.none");
  try {
    return new Intl.ListFormat(currentLocale, { style: "short", type: "conjunction" }).format(clean);
  } catch {
    return clean.join(", ");
  }
}
