/*
 * Pruebas del aviso de inicio con dashboard activo.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createEventSupport } from "../plugins/telegram-bridge-guardian/opencode/services/event-support.service.ts";
import { resetConfig } from "../plugins/telegram-bridge-guardian/shared/config.ts";

function makeHarness(subagent = false) {
  const state: any = {
    sessionID: "ses_1",
    title: "Prueba",
    projectLabel: "proyecto",
    branchName: "main",
    modelName: "modelo",
    agentName: "build",
    running: false,
    executing: false,
    status: "busy",
    pendingInbox: new Set(),
    startNoticeTimer: null,
    startNoticeSent: false,
    runRequestText: "solicitud",
    runRequestAt: Date.now(),
    startedAt: Date.now(),
  };
  const sent: Array<{ text: string; markup?: unknown }> = [];
  const started: Array<{ sessionID: string; startedAt: number; token?: string }> = [];
  const stored: Array<{ sessionID: string; text: string }> = [];
  const services: any = {
    sessionStatesByID: new Map([["ses_1", state]]),
    projectName: "proyecto",
    currentGitBranch: "main",
    displayAgent: (value: string) => value,
    logger: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
    sessionTree: {
      isSubagentSession: () => subagent,
    },
    formInteractions: {
      latestUserMessageText: async () => "solicitud remota",
    },
    requestTracking: {
      storeStartedRequest: (sessionID: string, _title: string, text: string) => {
        stored.push({ sessionID, text });
        return "abcdef0123456789";
      },
      deleteStartedRequest: () => undefined,
    },
    dashboard: {
      beginRequest: async (sessionID: string, startedAt: number, token?: string) => {
        started.push({ sessionID, startedAt, token });
      },
    },
    notifications: {
      runStarted: () => ({ text: "inicio", format: "html" }),
    },
    channel: {
      send: async (message: any) => {
        sent.push({ text: message.text, markup: message.channelData?.replyMarkup });
        return { ok: true };
      },
    },
  };
  return { services, state, sent, started, stored };
}

test("la raíz no envía aviso de inicio con dashboard activo, pero registra la solicitud", async () => {
  resetConfig({} as any);
  const harness = makeHarness(false);
  const support = createEventSupport(harness.services);
  await support.announceRunStarted("ses_1");
  assert.equal(harness.sent.length, 0);
  assert.equal(harness.stored.length, 1);
  assert.equal(harness.started[0]?.token, "abcdef0123456789");
  assert.equal(harness.state.startNoticeSent, true);
  resetConfig({} as any);
});

test("sin dashboard la raíz conserva el aviso de inicio", async () => {
  resetConfig({ TELEGRAM_DASHBOARD_ENABLED: "false" } as any);
  const harness = makeHarness(false);
  const support = createEventSupport(harness.services);
  await support.announceRunStarted("ses_1");
  assert.equal(harness.sent.length, 1);
  assert.equal(harness.stored.length, 1);
  assert.equal(harness.state.startNoticeSent, true);
  resetConfig({} as any);
});

test("un subagente no envía aviso por defecto", async () => {
  resetConfig({} as any);
  const harness = makeHarness(true);
  const support = createEventSupport(harness.services);
  await support.announceRunStarted("ses_1");
  assert.equal(harness.sent.length, 0);
  assert.equal(harness.stored.length, 0);
  assert.equal(harness.started.length, 0);
  assert.equal(harness.state.startNoticeSent, true);
  resetConfig({} as any);
});

test("un subagente conserva su aviso si se activa explícitamente", async () => {
  resetConfig({ GUARDIAN_NOTIFY_ON_SUBAGENT_START: "true" } as any);
  const harness = makeHarness(true);
  const support = createEventSupport(harness.services);
  await support.announceRunStarted("ses_1");
  assert.equal(harness.sent.length, 1);
  assert.equal(harness.stored.length, 0);
  assert.equal(harness.started.length, 0);
  resetConfig({} as any);
});
