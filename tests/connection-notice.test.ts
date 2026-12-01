/*
 * Pruebas del aviso de conexión: solo información útil para el usuario.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createPollingController } from "../plugins/telegram-bridge-guardian/telegram/infrastructure/polling.ts";
import { CONFIG } from "../plugins/telegram-bridge-guardian/shared/config.ts";
import { setLocale } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";

// Los textos de estas pruebas están en castellano.
setLocale("es", true);

function makeServices(overrides: Record<string, any> = {}): any {
  return {
    formatter: {
      header: (title: string) => `== ${title} ==`,
      versionLabel: () => "1.0.0",
    },
    workspaceRoot: "/tmp/workspace",
    getActiveSessionID: () => "",
    knownRootSessions: new Map(),
    sessionStatesByID: new Map(),
    autoApproval: { statusLabel: () => "activada · lectura" },
    isEventStreamRegistered: true,
    isSessionIdleHookRegistered: true,
    webhookManagementStatus: "sin webhook",
    ownedPollingLock: { path: "/tmp/lock" },
    telegramPollingState: "activo",
    logger: { warn: () => undefined, error: () => undefined, info: () => undefined },
    ...overrides,
  };
}

test("el aviso de conexión no muestra detalles internos y remite a /help", () => {
  const controller = createPollingController(makeServices());
  const text = controller.connectionNoticeText();

  assert.match(text, /usa \/help/i);
  assert.doesNotMatch(text, /Stream de eventos/i);
  assert.doesNotMatch(text, /Hook de cierre/i);
  assert.doesNotMatch(text, /Sesiones conocidas/i);
  assert.doesNotMatch(text, /Webhook/i);
  assert.doesNotMatch(text, /Lock/i);
  assert.doesNotMatch(text, /Herramientas Telegram/i);
});

test("el aviso de conexión ofrece cambiar al idioma contrario", () => {
  const controller = createPollingController(makeServices());
  assert.equal(controller.connectionNoticeMarkup().inline_keyboard[0][0].callback_data, "langconn:en");

  setLocale("en", true);
  try {
    assert.equal(
      controller.connectionNoticeMarkup().inline_keyboard[0][0].callback_data,
      "langconn:es",
    );
  } finally {
    setLocale("es", true);
  }
});

test("el aviso de conexión solo añade un aviso técnico cuando hay incidencia", () => {
  const config = CONFIG as any;
  const previousTwoWay = config.ENABLE_TWO_WAY_CHAT;
  config.ENABLE_TWO_WAY_CHAT = true;
  try {
    const streamController = createPollingController(
      makeServices({ isEventStreamRegistered: false }),
    );
    assert.match(streamController.connectionNoticeText(), /stream de eventos no está disponible/i);
    assert.doesNotMatch(streamController.connectionNoticeText(), /«Siempre»|Hook de cierre/i);

    const pollingController = createPollingController(
      makeServices({ webhookManagementStatus: "error al comprobar/eliminar" }),
    );
    assert.match(pollingController.connectionNoticeText(), /Polling de Telegram con incidencia/i);

    const lockController = createPollingController(
      makeServices({ telegramPollingState: "en espera de otra instancia" }),
    );
    assert.match(lockController.connectionNoticeText(), /Polling de Telegram con incidencia/i);
  } finally {
    config.ENABLE_TWO_WAY_CHAT = previousTwoWay;
  }
});
