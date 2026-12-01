/*
 * Pruebas del filtro de eventos por workspace en el orquestador de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { OpenCodeEventOrchestrator } from "../plugins/telegram-bridge-guardian/opencode/orchestrator.ts";

function makeOrchestrator(allowed: boolean, handled: string[]): OpenCodeEventOrchestrator {
  const handler = {
    types: ["session.text.ended"],
    handle: async (context: any) => {
      handled.push(context.sessionID);
    },
  };
  const registry = {
    find: (type: string) => (type === "session.text.ended" ? handler : undefined),
    findByRuntimeKey: (key: string) => (key === "text" ? handler : undefined),
  };
  const services: any = {
    sessionWorkspace: { isAllowed: async () => allowed },
    sessionStatesByID: new Map(),
    getOrCreateSessionState: (sessionID: string) => ({ sessionID, directory: "/tmp", infoFetchedAt: Date.now() }),
    sessionTree: { noteTreeActivity: () => undefined },
    logger: { warn: () => undefined, info: () => undefined, error: () => undefined, debug: () => undefined },
    pluginStartedAtMs: Date.now(),
  };
  return new OpenCodeEventOrchestrator(services, registry as any);
}

test("ignora eventos de una sesión de otro workspace", async () => {
  const handled: string[] = [];
  const orchestrator = makeOrchestrator(false, handled);
  await orchestrator.dispatchOpenCodeEvent({
    type: "session.text.ended",
    data: { sessionID: "ses_otro", text: "hola" },
  });
  assert.deepEqual(handled, []);
});

test("procesa eventos de una sesión permitida", async () => {
  const handled: string[] = [];
  const orchestrator = makeOrchestrator(true, handled);
  await orchestrator.dispatchOpenCodeEvent({
    type: "session.text.ended",
    data: { sessionID: "ses_propia", text: "hola" },
  });
  assert.deepEqual(handled, ["ses_propia"]);
});
