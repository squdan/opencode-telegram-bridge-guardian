/*
 * Pruebas de los contratos de canal y runtime y de la selección por entorno.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { resetConfig } from "../plugins/telegram-bridge-guardian/shared/config.ts";
import {
  assertSupportedAdapters,
  availableChannels,
  availableRuntimes,
  channelCapabilities,
  runtimeCapabilities,
  selectedChannelID,
  selectedRuntimeID,
} from "../plugins/telegram-bridge-guardian/kernel/adapter-registry.ts";
import type {
  ChannelPort,
  InboundEvent,
  OutboundMessage,
} from "../plugins/telegram-bridge-guardian/contracts/channel.ts";
import type { RuntimeEvent, RuntimePort } from "../plugins/telegram-bridge-guardian/contracts/runtime.ts";
import { FakeRuntime } from "./support/fake-runtime.ts";
import { makeFakeChannel } from "./support/fake-channel.ts";

function fakeChannel(): ChannelPort {
  const sent: OutboundMessage[] = [];
  return {
    id: "fake",
    capabilities: {
      edit: true,
      delete: false,
      inlineActions: true,
      menu: false,
      pin: false,
      threads: false,
      html: false,
      maxTextLength: 1000,
      maxActionBytes: 32,
    },
    async start() {},
    async stop() {},
    async send(message) {
      sent.push(message);
      return { ok: true, messageID: "1" };
    },
    async edit() {
      return { ok: true };
    },
    async remove() {},
    async answerAction() {},
  };
}

test("los valores por defecto mantienen Telegram y OpenCode", (t) => {
  t.after(() => resetConfig({}));
  resetConfig({});
  assert.equal(selectedChannelID(), "telegram");
  assert.equal(selectedRuntimeID(), "opencode");
  assert.deepEqual(availableChannels(), ["telegram"]);
  assert.deepEqual(availableRuntimes(), ["opencode"]);
  assert.doesNotThrow(() => assertSupportedAdapters());
});

test("un canal o runtime desconocido falla de forma explícita", (t) => {
  t.after(() => resetConfig({}));
  resetConfig({ GUARDIAN_CHANNEL: "whatsapp" });
  assert.throws(() => assertSupportedAdapters(), /canal no soportado: whatsapp/);
  resetConfig({ GUARDIAN_RUNTIME: "claudecode" });
  assert.throws(() => assertSupportedAdapters(), /runtime no soportado: claudecode/);
});

test("las capacidades describen el canal y el runtime", () => {
  assert.equal(channelCapabilities("telegram").maxActionBytes, 64);
  assert.equal(channelCapabilities("telegram").edit, true);
  const runtime = runtimeCapabilities("opencode");
  assert.equal(runtime.permissions, true);
  assert.equal(runtime.eventStream, true);
});

test("un canal falso puede sustituir al real sin tocar el dominio", async () => {
  const channel = fakeChannel();
  const events: InboundEvent[] = [];
  await channel.start(async (event) => {
    events.push(event);
  });
  const result = await channel.send({ text: "hola", format: "plain" });
  assert.equal(result.ok, true);
  assert.equal(channel.capabilities.inlineActions, true);
  assert.equal(channel.capabilities.maxActionBytes, 32);
  await channel.stop();
  assert.deepEqual(events, []);
});

test("un runtime falso implementa el contrato sin OpenCode", async () => {
  const events: RuntimeEvent[] = [];
  const runtime: RuntimePort = {
    id: "fake",
    capabilities: {
      sessions: true,
      prompts: true,
      interrupt: false,
      agents: false,
      permissions: true,
      forms: false,
      usage: false,
      storage: false,
      eventStream: true,
    },
    async start(handler) {
      await handler?.({ type: "session.updated", change: "created", session: { sessionID: "s1", title: "T" } });
    },
    async stop() {},
    async listSessions() {
      return [{ sessionID: "s1", title: "T" }];
    },
    async getSession() {
      return { sessionID: "s1", title: "T" };
    },
    async createSession() {
      return { sessionID: "s2", title: "Nueva" };
    },
    async prompt() {},
    async interrupt() {
      throw new Error("no soportado");
    },
    async switchAgent() {
      throw new Error("no soportado");
    },
    async listPermissions() {
      return [];
    },
    async replyPermission() {
      return [];
    },
  };
  await runtime.start(async (event) => {
    events.push(event);
  });
  assert.equal((await runtime.listSessions()).length, 1);
  assert.equal(events[0]?.type, "session.updated");
  assert.equal(runtime.capabilities.interrupt, false);
});

test("canal y runtime falsos completos se pueden intercambiar", async () => {
  const sent: Array<{ text: string; markup?: any }> = [];
  const channel = makeFakeChannel(sent);
  const inbound: string[] = [];
  await channel.start(async (event) => {
    inbound.push(event.type);
  });
  assert.equal(channel.capabilities.menu, true);
  assert.equal(await channel.pin?.("1"), true);
  await channel.setMenu?.([{ command: "help", description: "Ayuda" }]);
  await channel.emitForTest({
    type: "command",
    name: "/help",
    args: "",
    actor: { userID: "1", chatID: "2" },
    messageID: "m1",
  });
  assert.deepEqual(inbound, ["command"]);

  const runtime = new FakeRuntime();
  runtime.seedSession({ sessionID: "s1", title: "Sesión" });
  runtime.seedPermission({
    requestID: "r1",
    sessionID: "s1",
    action: "bash",
    resources: [],
    summary: "Permiso",
    createdAt: Date.now(),
  });
  const runtimeEvents: RuntimeEvent[] = [];
  await runtime.start(async (event) => {
    runtimeEvents.push(event);
  });
  await runtime.createSession({ title: "Nueva" });
  await runtime.prompt("s1", "hola");
  await runtime.interrupt("s1");
  await runtime.switchAgent("s1", "build");
  assert.equal((await runtime.listPermissions(["s1"])).length, 1);
  assert.equal(
    (await runtime.replyPermission([
      { sessionID: "s1", requestID: "r1", decision: "once" },
    ]))[0]?.ok,
    true,
  );
  await runtime.ingest({ type: "activity", sessionID: "s1", status: "idle" });
  assert.equal(runtimeEvents[0]?.type, "activity");
  assert.equal(await runtime.storage?.get("k"), "value:k");
  assert.equal(await runtime.forms?.submit("f1", { a: "b" }), true);
  await runtime.stop();
});
