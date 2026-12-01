/*
 * Pruebas del transporte de Telegram: reintentos y fallback de HTML.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";

process.env.TELEGRAM_BOT_TOKEN = "123456:abcdefghijklmnopqrstuvwxyz";
process.env.TELEGRAM_CHAT_ID = "123456789";
const { createTelegramClient } = await import(
  "../plugins/telegram-bridge-guardian/telegram/infrastructure/client.ts"
);
const { resetLocaleForTests } = await import(
  "../plugins/telegram-bridge-guardian/shared/i18n/index.ts"
);
const { resetConfig } = await import("../plugins/telegram-bridge-guardian/shared/config.ts");

resetLocaleForTests("en", true);
resetConfig(process.env);

function makeServices(): any {
  return {
    isTelegramReady: true,
    isShuttingDown: false,
    abortController: new AbortController(),
    logger: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("reintenta un 5xx transitorio antes de rendirse", async () => {
  const calls: any[] = [];
  const previous = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: any) => {
    calls.push(JSON.parse(init.body));
    if (calls.length === 1) {
      return jsonResponse({ ok: false, error_code: 502, description: "Bad Gateway" }, 502);
    }
    return jsonResponse({ ok: true, result: { message_id: 7 } });
  }) as typeof fetch;
  try {
    const client = createTelegramClient(makeServices());
    const result = await client.sendMessageEx("hola", undefined, { critical: true });
    assert.equal(result.ok, true);
    assert.equal(result.messageId, 7);
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = previous;
  }
});

test("si Telegram rechaza el HTML, reenvía el mismo mensaje en texto plano", async () => {
  const calls: any[] = [];
  const previous = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: any) => {
    calls.push(JSON.parse(init.body));
    if (calls.length === 1) {
      return jsonResponse(
        { ok: false, error_code: 400, description: "Bad Request: can't parse entities" },
        400,
      );
    }
    return jsonResponse({ ok: true, result: { message_id: 8 } });
  }) as typeof fetch;
  try {
    const client = createTelegramClient(makeServices());
    const result = await client.sendMessageEx("<b>hola</b>", undefined, {
      parseMode: "HTML",
    });
    assert.equal(result.ok, true);
    assert.equal(result.messageId, 8);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].parse_mode, "HTML");
    assert.equal(calls[1].parse_mode, undefined);
    assert.match(calls[1].text, /hola/);
  } finally {
    globalThis.fetch = previous;
  }
});

test("las tarjetas críticas agotan más intentos que las informativas", async () => {
  const calls: any[] = [];
  const previous = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: any) => {
    calls.push(JSON.parse(init.body));
    if (calls.length <= 2) {
      return jsonResponse({ ok: false, error_code: 503, description: "Unavailable" }, 503);
    }
    return jsonResponse({ ok: true, result: { message_id: 9 } });
  }) as typeof fetch;
  try {
    const client = createTelegramClient(makeServices());
    const result = await client.sendMessageEx("permiso", undefined, { critical: true });
    assert.equal(result.ok, true);
    assert.equal(result.messageId, 9);
    assert.equal(calls.length, 3);
  } finally {
    globalThis.fetch = previous;
  }
});

test("answerCallback trunca a 200 caracteres sin partir emojis", async () => {
  const calls: any[] = [];
  const previous = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: any) => {
    calls.push(JSON.parse(init.body));
    return jsonResponse({ ok: true, result: true });
  }) as typeof fetch;
  try {
    const client = createTelegramClient(makeServices());
    await client.answerCallback("cb", "x".repeat(500));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].text.length, 200);
    assert.ok(calls[0].text.endsWith("…"));

    calls.length = 0;
    await client.answerCallback("cb", "a".repeat(198) + "😀".repeat(10));
    assert.ok(calls[0].text.length <= 200);
    const beforeEllipsis = calls[0].text.charCodeAt(calls[0].text.length - 2);
    assert.ok(!(beforeEllipsis >= 0xd800 && beforeEllipsis <= 0xdbff));

    calls.length = 0;
    await client.answerCallback("cb", "ok");
    assert.equal(calls[0].text, "ok");
  } finally {
    globalThis.fetch = previous;
  }
});

test("sendMessage no reintenta un ECONNRESET que pudo haberse entregado", async () => {
  let calls = 0;
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => {
    calls += 1;
    throw Object.assign(new TypeError("fetch failed"), {
      cause: { code: "ECONNRESET" },
    });
  }) as typeof fetch;
  try {
    const client = createTelegramClient(makeServices());
    const result = await client.sendMessageEx("permiso", undefined, { critical: true });
    assert.equal(result.ok, false);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = previous;
  }
});
