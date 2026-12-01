/*
 * Pruebas del sistema de traducciones.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { en } from "../plugins/telegram-bridge-guardian/shared/i18n/en.ts";
import { es, type I18nKey } from "../plugins/telegram-bridge-guardian/shared/i18n/es.ts";
import {
  applyTelegramLanguage,
  getLocale,
  getLocaleSource,
  resetLocaleForTests,
  resolveLocale,
  setLocaleAuto,
  t,
} from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";

const PLACEHOLDER = /\{([a-zA-Z0-9_]+)\}/g;

function placeholders(template: string): string[] {
  return [...new Set([...template.matchAll(PLACEHOLDER)].map((match) => match[1]))].sort();
}

test("es y en tienen exactamente las mismas claves", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(es).sort());
});

test("todos los textos están presentes y no vacíos", () => {
  for (const [key, value] of Object.entries(en)) {
    assert.ok(value.trim().length > 0, `en.${key} vacío`);
  }
  for (const [key, value] of Object.entries(es)) {
    assert.ok(value.trim().length > 0, `es.${key} vacío`);
  }
});

test("los placeholders coinciden entre idiomas", () => {
  for (const key of Object.keys(es) as I18nKey[]) {
    assert.deepEqual(
      placeholders(en[key]),
      placeholders(es[key]),
      `placeholders distintos en ${key}`,
    );
  }
});

test("resolveLocale cae a inglés salvo castellano", () => {
  assert.equal(resolveLocale("es"), "es");
  assert.equal(resolveLocale("es-ES"), "es");
  assert.equal(resolveLocale("en-US"), "en");
  assert.equal(resolveLocale("fr"), "en");
  assert.equal(resolveLocale(undefined), "en");
});

test("el idioma de Telegram solo se aplica si no hay elección manual", () => {
  resetLocaleForTests("en", false);
  assert.equal(applyTelegramLanguage("es-ES"), "es");
  assert.equal(getLocale(), "es");
  assert.equal(applyTelegramLanguage("en-US"), "en");

  resetLocaleForTests("en", true);
  assert.equal(applyTelegramLanguage("es-ES"), "en");
});

test("t interpola parámetros y respeta la locale elegida", () => {
  resetLocaleForTests("es", true);
  assert.equal(t("language.set", { locale: "es" }), "Idioma cambiado a es.");
  assert.equal(t("status.step", { step: "edit" }, "en"), "Current step: edit");
  resetLocaleForTests("en", false);
});

test("setLocaleAuto vuelve a la detección automática y normaliza códigos regionales", () => {
  resetLocaleForTests("es", true);
  assert.equal(getLocaleSource(), "manual");
  setLocaleAuto("en");
  assert.equal(getLocale(), "en");
  assert.equal(getLocaleSource(), "default");
  assert.equal(applyTelegramLanguage("es-MX"), "es");
  assert.equal(getLocaleSource(), "telegram");
});
