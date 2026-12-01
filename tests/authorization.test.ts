/*
 * Pruebas de autorización de actualizaciones de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { isAuthorizedTelegramUpdateFor } from "../plugins/telegram-bridge-guardian/telegram/authorization.ts";

const USER = 123456789;
const CHAT = 123456789;
const GROUP = -100123456789;

function message(chatID: number, senderID: number): any {
  return {
    message: {
      chat: { id: chatID, type: chatID < 0 ? "supergroup" : "private" },
      from: { id: senderID },
      text: "hola",
    },
  };
}

function callback(chatID: number, senderID: number): any {
  return {
    callback_query: {
      id: "cb",
      from: { id: senderID },
      message: { chat: { id: chatID } },
      data: "perm:0123456789abcdef:once",
    },
  };
}

test("rechaza chats distintos del configurado", () => {
  assert.equal(isAuthorizedTelegramUpdateFor(message(USER, USER), String(CHAT), new Set()), true);
  assert.equal(
    isAuthorizedTelegramUpdateFor(message(999, USER), String(CHAT), new Set()),
    false,
  );
});

test("en privado sin allowlist solo se admite el mismo id que el chat", () => {
  assert.equal(isAuthorizedTelegramUpdateFor(message(CHAT, USER), String(CHAT), new Set()), true);
  assert.equal(
    isAuthorizedTelegramUpdateFor(message(CHAT, USER + 1), String(CHAT), new Set()),
    false,
  );
});

test("en grupos la allowlist es obligatoria", () => {
  assert.equal(
    isAuthorizedTelegramUpdateFor(message(GROUP, USER), String(GROUP), new Set()),
    false,
  );
  assert.equal(
    isAuthorizedTelegramUpdateFor(
      message(GROUP, USER),
      String(GROUP),
      new Set([String(USER)]),
    ),
    true,
  );
  assert.equal(
    isAuthorizedTelegramUpdateFor(
      message(GROUP, USER + 1),
      String(GROUP),
      new Set([String(USER)]),
    ),
    false,
  );
});

test("los callbacks usan el remitente del callback y el chat del mensaje", () => {
  assert.equal(
    isAuthorizedTelegramUpdateFor(
      callback(GROUP, USER),
      String(GROUP),
      new Set([String(USER)]),
    ),
    true,
  );
  assert.equal(
    isAuthorizedTelegramUpdateFor(
      callback(GROUP, USER + 1),
      String(GROUP),
      new Set([String(USER)]),
    ),
    false,
  );
  assert.equal(
    isAuthorizedTelegramUpdateFor(callback(GROUP, USER), String(GROUP), new Set()),
    false,
  );
});

test("sin remitente o sin chat se rechaza", () => {
  assert.equal(
    isAuthorizedTelegramUpdateFor({ message: { chat: { id: CHAT } } } as any, String(CHAT), new Set()),
    false,
  );
  assert.equal(
    isAuthorizedTelegramUpdateFor(
      { message: { from: { id: USER } } } as any,
      String(CHAT),
      new Set(),
    ),
    false,
  );
});
