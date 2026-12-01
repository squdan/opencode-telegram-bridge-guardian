/*
 * Pruebas del bus de comandos de entrada.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { TelegramCommandBus } from "../plugins/telegram-bridge-guardian/telegram/command-bus.ts";
import { TelegramCommandRegistry } from "../plugins/telegram-bridge-guardian/telegram/command-registry.ts";
import type { OutboundMessage } from "../plugins/telegram-bridge-guardian/contracts/channel.ts";

function makeServices(formText = false): any {
  return {
    permissionManager: { pruneExpiredPermissions: () => undefined },
    formInteractions: {
      pruneExpiredForms: () => undefined,
      captureTextAnswer: async () => formText,
    },
    pendingPermissionCardsByToken: new Map(),
    pendingFormTitleBySessionID: new Map(),
    unroutedFormTitlesByFormID: new Map(),
    telegramClient: { sendMessage: async () => true },
  };
}

test("un comando registrado se ejecuta y recibe sus argumentos", async () => {
  const received: string[] = [];
  const sent: OutboundMessage[] = [];
  const registry = new TelegramCommandRegistry([
    {
      names: ["/ping"],
      description: "ping",
      execute: async (context) => {
        received.push(context.args);
        await context.reply("pong");
      },
    },
  ]);
  const bus = new TelegramCommandBus(makeServices(), registry);
  const result = await bus.execute(
    { text: "/ping hola", actor: { userID: "1", chatID: "2" } },
    async (message) => {
      sent.push(message);
      return { ok: true, messageID: "10" };
    },
  );
  assert.deepEqual(result, { handled: true, action: "command" });
  assert.deepEqual(received, ["hola"]);
  assert.equal(sent[0]?.text, "pong");
  assert.equal(sent[0]?.format, "plain");
});

test("un comando desconocido responde con la ayuda", async () => {
  const sent: OutboundMessage[] = [];
  const registry = new TelegramCommandRegistry([]);
  const bus = new TelegramCommandBus(makeServices(), registry);
  const result = await bus.execute(
    { text: "/nope", actor: { userID: "1", chatID: "2" } },
    async (message) => {
      sent.push(message);
      return { ok: true };
    },
  );
  assert.equal(result.action, "unknown");
  assert.ok(sent.length > 0);
});

test("el texto pendiente de un formulario tiene prioridad", async () => {
  const registry = new TelegramCommandRegistry([
    {
      names: ["/ping"],
      description: "ping",
      execute: async () => {
        throw new Error("no debería ejecutarse");
      },
    },
  ]);
  const bus = new TelegramCommandBus(makeServices(true), registry);
  const result = await bus.execute(
    { text: "respuesta libre", actor: { userID: "1", chatID: "2" } },
    async () => ({ ok: true }),
  );
  assert.deepEqual(result, { handled: true, action: "form-text" });
});
