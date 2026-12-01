/*
 * Pruebas de resolución del idioma antes del aviso de conexión.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createPollingController } from "../plugins/telegram-bridge-guardian/telegram/infrastructure/polling.ts";
import { CONFIG } from "../plugins/telegram-bridge-guardian/shared/config.ts";
import {
  getLocale,
  resetLocaleForTests,
} from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";

function makeServices(options: {
  stored?: string;
  updates?: any[];
} = {}): any {
  const written: Array<{ key: string; value: unknown }> = [];
  let released = 0;
  let apiCalls = 0;
  return {
    written,
    released: () => released,
    apiCalls: () => apiCalls,
    logger: { debug: () => undefined, warn: () => undefined, error: () => undefined, info: () => undefined },
    abortController: { signal: { aborted: false } },
    ctx: {
      storage: {
        get: async () => options.stored,
        set: async (key: string, value: unknown) => {
          written.push({ key, value });
        },
      },
    },
    pollingLockManager: {
      acquire: () => ({ acquired: true }),
      release: () => { released += 1; },
    },
    telegramClient: {
      api: async () => {
        apiCalls += 1;
        return options.updates || [];
      },
    },
  };
}

test("detecta el idioma del último update y lo persiste", async () => {
  resetLocaleForTests("en", false);
  const config = CONFIG as any;
  const previous = config.ENABLE_TWO_WAY_CHAT;
  config.ENABLE_TWO_WAY_CHAT = true;
  try {
    const services = makeServices({
      updates: [{ message: { from: { language_code: "es-ES" } } }],
    });
    const controller = createPollingController(services);
    await controller.resolveStartupLocale();
    assert.equal(getLocale(), "es");
    assert.deepEqual(services.written, [{ key: "telegram.languageCode", value: "es" }]);
    assert.equal(services.released(), 1);
  } finally {
    config.ENABLE_TWO_WAY_CHAT = previous;
    resetLocaleForTests("en", false);
  }
});

test("usa el idioma persistido sin consultar Telegram", async () => {
  resetLocaleForTests("en", false);
  const services = makeServices({ stored: "es-ES" });
  const controller = createPollingController(services);
  await controller.resolveStartupLocale();
  assert.equal(getLocale(), "es");
  assert.equal(services.apiCalls(), 0);
});

test("una elección manual no se pisa al arrancar", async () => {
  resetLocaleForTests("es", true);
  const services = makeServices({
    updates: [{ message: { from: { language_code: "en-US" } } }],
  });
  const controller = createPollingController(services);
  await controller.resolveStartupLocale();
  assert.equal(getLocale(), "es");
  assert.equal(services.apiCalls(), 0);
});
