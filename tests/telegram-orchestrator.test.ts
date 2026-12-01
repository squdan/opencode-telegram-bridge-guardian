/*
 * Pruebas del orquestador de actualizaciones de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";

process.env.TELEGRAM_BOT_TOKEN = "123456:abcdefghijklmnopqrstuvwxyz";
process.env.TELEGRAM_CHAT_ID = "123456789";
process.env.TELEGRAM_ALLOWED_USER_IDS = "123456789";
process.env.TELEGRAM_MAX_MESSAGE_AGE_SECONDS = "120";

const { isTelegramMessageFresh, TelegramUpdateOrchestrator } = await import(
  "../plugins/telegram-bridge-guardian/telegram/orchestrator.ts"
);
const { TelegramCommandRegistry } = await import(
  "../plugins/telegram-bridge-guardian/telegram/command-registry.ts"
);
const { resetConfig } = await import("../plugins/telegram-bridge-guardian/shared/config.ts");
const { resetLocaleForTests } = await import(
  "../plugins/telegram-bridge-guardian/shared/i18n/index.ts"
);

resetConfig(process.env);
resetLocaleForTests("en", true);

const CHAT_ID = 123456789;
const NOW_MS = 1_800_000_000_000;
const NOW_S = Math.floor(NOW_MS / 1000);

function message(overrides: Record<string, unknown> = {}): any {
  return {
    message_id: 1,
    date: NOW_S,
    text: "/ping",
    chat: { id: CHAT_ID, type: "private" },
    from: { id: CHAT_ID, language_code: "en" },
    ...overrides,
  };
}

test("el filtro de antigüedad acepta mensajes recientes y sin fecha", () => {
  assert.equal(isTelegramMessageFresh({ date: NOW_S }, 120, NOW_MS), true);
  assert.equal(isTelegramMessageFresh({ date: NOW_S - 120 }, 120, NOW_MS), true);
  assert.equal(isTelegramMessageFresh({}, 120, NOW_MS), true);
  assert.equal(isTelegramMessageFresh(undefined, 120, NOW_MS), true);
});

test("el filtro de antigüedad descarta mensajes viejos y respeta 0 = desactivado", () => {
  assert.equal(isTelegramMessageFresh({ date: NOW_S - 121 }, 120, NOW_MS), false);
  assert.equal(isTelegramMessageFresh({ date: NOW_S - 10_000 }, 120, NOW_MS), false);
  assert.equal(isTelegramMessageFresh({ date: NOW_S - 10_000 }, 0, NOW_MS), true);
});

test("un mensaje viejo no se despacha aunque esté autorizado", async () => {
  const calls: string[] = [];
  const warnings: string[] = [];
  const services: any = {
    logger: {
      debug: () => undefined,
      info: () => undefined,
      warn: (text: string) => warnings.push(text),
      error: () => undefined,
    },
    permissionManager: { pruneExpiredPermissions: () => undefined },
    formInteractions: {
      pruneExpiredForms: () => undefined,
      captureTextAnswer: async () => false,
    },
    ctx: { storage: { set: async () => undefined } },
    telegramClient: { sendMessage: async () => true },
  };
  const registry = new TelegramCommandRegistry([
    {
      names: ["/ping"],
      description: "ping",
      execute: async () => {
        calls.push("ping");
      },
    },
  ]);
  const orchestrator = new TelegramUpdateOrchestrator(services, registry);

  await orchestrator.dispatchTelegramUpdate({
    update_id: 1,
    message: message({ date: Math.floor(Date.now() / 1000) - 3600 }),
  } as any);
  assert.deepEqual(calls, []);
  assert.ok(warnings.some((text) => text.includes("antigüedad")));

  await orchestrator.dispatchTelegramUpdate({
    update_id: 2,
    message: message({ date: Math.floor(Date.now() / 1000) }),
  } as any);
  assert.deepEqual(calls, ["ping"]);
});

test("un update de otro chat no se despacha", async () => {
  const calls: string[] = [];
  const services: any = {
    logger: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
    permissionManager: { pruneExpiredPermissions: () => undefined },
    formInteractions: { pruneExpiredForms: () => undefined, captureTextAnswer: async () => false },
    ctx: { storage: { set: async () => undefined } },
    telegramClient: { sendMessage: async () => true },
  };
  const registry = new TelegramCommandRegistry([
    {
      names: ["/ping"],
      description: "ping",
      execute: async () => {
        calls.push("ping");
      },
    },
  ]);
  const orchestrator = new TelegramUpdateOrchestrator(services, registry);
  await orchestrator.dispatchTelegramUpdate({
    update_id: 1,
    message: message({
      chat: { id: CHAT_ID + 1, type: "private" },
      from: { id: CHAT_ID + 1, language_code: "en" },
    }),
  } as any);
  assert.deepEqual(calls, []);
});
