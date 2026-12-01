/*
 * Pruebas del resumen de estado de una solicitud.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createSessionTree } from "../plugins/telegram-bridge-guardian/opencode/services/session-tree.service.ts";
import { setLocale } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";

setLocale("es", true);

function makeServices(overrides: Record<string, any> = {}): any {
  return {
    sessionStatesByID: new Map(),
    runsByRootSessionID: new Map(),
    pendingPermissionCardsByToken: new Map(),
    pendingFormTitleBySessionID: new Map(),
    formatter: { header: () => "HEADER" },
    ...overrides,
  };
}

function makeState(overrides: Record<string, any> = {}): any {
  return {
    sessionID: "ses_1",
    title: "Título",
    parentID: "",
    forkOf: "",
    executing: true,
    running: true,
    status: "busy",
    lastOutcome: "",
    lastActivityAt: Date.now(),
    lastIdleAt: 0,
    activeShells: new Map(),
    pendingInbox: new Set(),
    idleBackground: new Map(),
    toolNames: new Map(),
    usageKnown: false,
    inputTokens: 0,
    outputTokens: 0,
    totalCost: 0,
    ...overrides,
  };
}

test("describeRunStatus resume una ejecución en curso", () => {
  const state = makeState();
  const services = makeServices({ sessionStatesByID: new Map([["ses_1", state]]) });
  const tree = createSessionTree(services);
  const status = tree.describeRunStatus({
    sessionID: "ses_1",
    title: "Título",
    text: "arregla el bug",
    createdAt: Date.now() - 1000,
    startedAt: Date.now() - 1000,
    expiresAt: Date.now() + 1000,
  });
  assert.match(status.short, /En ejecución/);
  assert.match(status.long, /arregla el bug/);
  assert.match(status.long, /Detalles de la sesión/);
});

test("describeRunStatus informa de una solicitud finalizada", () => {
  const completedAt = Date.now() - 5000;
  const state = makeState({
    executing: false,
    running: false,
    status: "idle",
    lastOutcome: "succeeded",
    lastIdleAt: completedAt,
  });
  const services = makeServices({
    sessionStatesByID: new Map([["ses_1", state]]),
    runsByRootSessionID: new Map([
      [
        "ses_1",
        {
          rootID: "ses_1",
          startedAt: completedAt - 10000,
          lastActivityAt: completedAt,
          finalized: true,
          completedAt,
        },
      ],
    ]),
  });
  const tree = createSessionTree(services);
  const status = tree.describeRunStatus({
    sessionID: "ses_1",
    title: "Título",
    text: "arregla el bug",
    createdAt: completedAt - 10000,
    startedAt: completedAt - 10000,
    expiresAt: Date.now() + 1000,
  });
  assert.match(status.short, /Finalizada/);
  assert.match(status.long, /resultado está en el mensaje de cierre/);
});
