/*
 * Pruebas del borrado de historial de solicitudes por sesión y al parar.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createEventSupport } from "../plugins/telegram-bridge-guardian/opencode/services/event-support.service.ts";

function makeServices() {
  const auditCleared: string[] = [];
  let auditAllClears = 0;
  let decisionAllClears = 0;
  const decisionCleared: string[] = [];
  const services: any = {
    auditLog: {
      clearSession: (sessionID: string) => { auditCleared.push(sessionID); },
      clearAll: () => { auditAllClears += 1; },
    },
    decisionAudit: {
      clearSession: (sessionID: string) => { decisionCleared.push(sessionID); },
      clearAll: () => { decisionAllClears += 1; },
    },
    startedRequestsByToken: new Map([
      ["a", { sessionID: "ses_1", text: "uno" }],
      ["b", { sessionID: "ses_2", text: "dos" }],
    ]),
    finalResultsByToken: new Map([
      ["r1", { sessionID: "ses_1", text: "uno" }],
      ["r2", { sessionID: "ses_2", text: "dos" }],
    ]),
    decidedPermissionSnapshotsByID: new Map([
      ["d1", { sessionID: "ses_1" }],
      ["d2", { sessionID: "ses_2" }],
    ]),
    pendingPermissionCardsByToken: new Map([
      ["p1", { flushTimer: null }],
    ]),
    permissionCardTokenByRequest: new Map([["ses_1:req", "p1"]]),
    permissionCardTokenByGroupKey: new Map([["g", "p1"]]),
    pendingFormTitleBySessionID: new Map([["ses_1", "Formulario"]]),
    unroutedFormTitlesByFormID: new Map([["f1", "Formulario"]]),
    capturedToolInputsBySessionAndCall: new Map([["k", {}]]),
    streamingToolInputBuffersBySessionAndCall: new Map([["k", {}]]),
  };
  return {
    services,
    support: createEventSupport(services),
    auditCleared: () => auditCleared,
    auditAllClears: () => auditAllClears,
    decisionAllClears: () => decisionAllClears,
    decisionCleared: () => decisionCleared,
  };
}

test("una nueva petición limpia solo el historial de su sesión", () => {
  const { services, support, auditCleared, decisionCleared } = makeServices();
  support.clearRequestHistory("ses_1");
  assert.deepEqual(auditCleared(), ["ses_1"]);
  assert.deepEqual(decisionCleared(), ["ses_1"]);
  assert.deepEqual([...services.startedRequestsByToken.keys()], ["b"]);
  assert.deepEqual([...services.finalResultsByToken.keys()], ["r2"]);
  assert.deepEqual([...services.decidedPermissionSnapshotsByID.keys()], ["d2"]);
  // Los permisos pendientes activos no se tocan.
  assert.equal(services.pendingPermissionCardsByToken.size, 1);
});

test("parar el plugin limpia todo el historial efímero", () => {
  const {
    services,
    support,
    auditAllClears,
    decisionAllClears,
  } = makeServices();
  support.clearAllRequestHistory();
  assert.equal(auditAllClears(), 1);
  assert.equal(decisionAllClears(), 1);
  assert.equal(services.startedRequestsByToken.size, 0);
  assert.equal(services.finalResultsByToken.size, 0);
  assert.equal(services.decidedPermissionSnapshotsByID.size, 0);
  assert.equal(services.pendingPermissionCardsByToken.size, 0);
  assert.equal(services.pendingFormTitleBySessionID.size, 0);
});
