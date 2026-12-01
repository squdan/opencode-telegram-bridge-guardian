/*
 * Pruebas de los adaptadores concretos contra sus contratos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { TelegramChannel } from "../plugins/telegram-bridge-guardian/telegram/adapters/channel.adapter.ts";
import { OpenCodeRuntime } from "../plugins/telegram-bridge-guardian/opencode/adapters/runtime.adapter.ts";

test("TelegramChannel traduce el contrato a la Bot API", async () => {
  const calls: Array<{ method: string; args: any[] }> = [];
  const services: any = {
    logger: { debug: () => undefined, warn: () => undefined, error: () => undefined },
    telegramClient: {
      sendMessageEx: async (...args: any[]) => {
        calls.push({ method: "sendMessageEx", args });
        return { ok: true, messageId: 42 };
      },
      editMessageText: async (...args: any[]) => {
        calls.push({ method: "editMessageText", args });
        return { ok: true };
      },
      answerCallback: async (...args: any[]) => {
        calls.push({ method: "answerCallback", args });
      },
      setMyCommands: async (...args: any[]) => {
        calls.push({ method: "setMyCommands", args });
        return true;
      },
      pinChatMessage: async (...args: any[]) => {
        calls.push({ method: "pinChatMessage", args });
        return true;
      },
    },
  };
  const channel = new TelegramChannel(services);
  assert.equal(channel.id, "telegram");
  assert.equal(channel.capabilities.edit, true);

  const sent = await channel.send({
    text: "hola",
    format: "html",
    channelData: { replyMarkup: { inline_keyboard: [] } },
  });
  assert.deepEqual(sent, { ok: true, messageID: "42" });
  assert.equal(calls[0]?.args[2]?.parseMode, "HTML");

  const edited = await channel.edit("42", { text: "editado", format: "html" });
  assert.equal(edited.ok, true);
  assert.equal(calls[1]?.args[0], 42);

  await channel.answerAction("cb1", "ok");
  await channel.setMenu([{ command: "help", description: "Ayuda" }]);
  assert.equal(await channel.pin("42"), true);
});

test("OpenCodeRuntime expone operaciones y normaliza eventos", async () => {
  const calls: Array<{ method: string; args: any }> = [];
  const ctx: any = {
    session: {
      list: async (args: any) => {
        calls.push({ method: "session.list", args });
        return [{ id: "s1", title: "Sesión" }];
      },
      get: async (args: any) => {
        calls.push({ method: "session.get", args });
        return { id: "s1", title: "Sesión", location: { directory: "/tmp" } };
      },
      create: async (args: any) => {
        calls.push({ method: "session.create", args });
        return { id: "s2", title: "Nueva" };
      },
      prompt: async (args: any) => {
        calls.push({ method: "session.prompt", args });
      },
      interrupt: async (args: any) => {
        calls.push({ method: "session.interrupt", args });
      },
      switchAgent: async (args: any) => {
        calls.push({ method: "session.switchAgent", args });
      },
    },
    permission: {
      list: async (args: any) => {
        calls.push({ method: "permission.list", args });
        return [{ id: "r1", sessionID: "s1", action: "bash" }];
      },
      reply: async (args: any) => {
        calls.push({ method: "permission.reply", args });
      },
    },
    storage: {
      get: async () => "x",
      set: async () => undefined,
    },
  };
  const runtime = new OpenCodeRuntime({ workspaceRoot: "/tmp", ctx } as any);
  const events: any[] = [];
  await runtime.start(async (event) => {
    events.push(event);
  });
  await runtime.ingest({ type: "session.execution.succeeded", data: {} });
  assert.equal(events[0]?.type, "run.finished");
  assert.equal(events[0]?.outcome, "succeeded");

  assert.equal((await runtime.listSessions()).length, 1);
  assert.equal((await runtime.getSession("s1"))?.sessionID, "s1");
  assert.equal((await runtime.createSession({ title: "Nueva" }))?.sessionID, "s2");
  await runtime.prompt("s1", "hola");
  await runtime.interrupt("s1");
  await runtime.switchAgent("s1", "build");
  assert.equal((await runtime.listPermissions(["s1"])).length, 1);
  const replies = await runtime.replyPermission([
    { sessionID: "s1", requestID: "r1", decision: "once" },
  ]);
  assert.equal(replies[0]?.ok, true);
  assert.equal((await runtime.storage?.get("k")) as string, "x");
  await runtime.stop();
});
