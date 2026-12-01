/*
 * Pruebas del esquema declarativo de configuración.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { CONFIG_SCHEMA, schemaKeys } from "../plugins/telegram-bridge-guardian/shared/config-schema.ts";
import { parseConfig } from "../plugins/telegram-bridge-guardian/shared/config.ts";

test("cada entrada del esquema tiene entorno, grupo y tipo", () => {
  for (const key of schemaKeys()) {
    const entry = CONFIG_SCHEMA[key];
    assert.match(entry.env, /^(TELEGRAM|OPENCODE|GUARDIAN)_[A-Z0-9_]+$/);
    assert.ok(entry.group.length > 0);
    assert.ok(["boolean", "integer", "percent", "string", "loglevel"].includes(entry.kind));
  }
  assert.ok(schemaKeys().length >= 50);
});

test("el parseo deriva del esquema y respeta tipos y rangos", () => {
  const config = parseConfig({
    GUARDIAN_CHANNEL: "TELEGRAM",
    TELEGRAM_ENABLE_TWO_WAY_CHAT: "yes",
    TELEGRAM_DASHBOARD_UPDATE_MS: "999999",
    GUARDIAN_LOG_LEVEL: "debug",
    GUARDIAN_LOCALE: "",
  });
  assert.equal(config.GUARDIAN_CHANNEL, "telegram");
  assert.equal(config.ENABLE_TWO_WAY_CHAT, true);
  assert.equal(config.DASHBOARD_UPDATE_MS, 60000);
  assert.equal(config.LOG_LEVEL, "debug");
  assert.equal(config.LOCALE, "en");
});

test("los valores inválidos vuelven al predeterminado", () => {
  const config = parseConfig({
    TELEGRAM_ENABLE_TWO_WAY_CHAT: "quizá",
    GUARDIAN_PENDING_REMINDER_MS: "no-es-numero",
    GUARDIAN_LOG_LEVEL: "verbose",
  });
  assert.equal(config.ENABLE_TWO_WAY_CHAT, false);
  assert.equal(config.PENDING_REMINDER_MS, 600000);
  assert.equal(config.LOG_LEVEL, "error");
});

test("los avisos de inicio de subagentes están desactivados por defecto", () => {
  assert.equal(parseConfig({}).NOTIFY_ON_SUBAGENT_START, false);
  assert.equal(
    parseConfig({ GUARDIAN_NOTIFY_ON_SUBAGENT_START: "true" })
      .NOTIFY_ON_SUBAGENT_START,
    true,
  );
});

test("el nivel de log por defecto es error y los valores válidos se respetan", () => {
  assert.equal(parseConfig({}).LOG_LEVEL, "error");
  for (const level of ["debug", "info", "warn", "error"] as const) {
    assert.equal(parseConfig({ GUARDIAN_LOG_LEVEL: level }).LOG_LEVEL, level);
  }
});

test("el porcentaje de confianza para unknown se valida y normaliza", () => {
  assert.equal(parseConfig({}).WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT, 85);
  assert.equal(
    parseConfig({ GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT: "90" })
      .WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT,
    90,
  );
  assert.equal(
    parseConfig({ GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT: "85%" })
      .WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT,
    85,
  );
  assert.equal(
    parseConfig({ GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT: "0.85" })
      .WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT,
    85,
  );
  assert.equal(
    parseConfig({ GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT: "10" })
      .WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT,
    80,
  );
  assert.equal(
    parseConfig({ GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT: "150" })
      .WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT,
    100,
  );
  assert.equal(
    parseConfig({ GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT: "no-es-numero" })
      .WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT,
    85,
  );
});
