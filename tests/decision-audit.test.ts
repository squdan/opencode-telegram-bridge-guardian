/*
 * Pruebas del registro de decisiones por sesión.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createDecisionAudit } from "../plugins/telegram-bridge-guardian/opencode/services/decision-audit.service.ts";

function entry(sessionID: string, requestID: string, kind: "auto-approved" | "manual-approved" | "manual-rejected" = "auto-approved") {
  return {
    kind,
    sessionID,
    requestID,
    action: "bash",
    intent: "Ejecutar los tests",
    summary: "npm test",
    risk: "medio",
    capabilities: ["tests"],
    localDecision: "once/medio",
    localReason: "tests del proyecto",
  };
}

test("registra, cuenta y recupera decisiones por sesión", () => {
  const audit = createDecisionAudit(() => 1000);
  const first = audit.record(entry("ses_1", "req_1"));
  audit.record(entry("ses_1", "req_2", "manual-approved"));
  audit.record(entry("ses_1", "req_3", "manual-rejected"));
  audit.record(entry("ses_2", "req_4"));

  assert.equal(first.id.length, 16);
  assert.deepEqual(audit.counts("ses_1"), {
    manualApproved: 1,
    autoApproved: 1,
    manualRejected: 1,
  });
  assert.deepEqual(audit.counts("ses_2"), {
    manualApproved: 0,
    autoApproved: 1,
    manualRejected: 0,
  });
  assert.equal(audit.listBySession("ses_1").length, 3);
  assert.equal(audit.get(first.id)?.requestID, "req_1");
});

test("es idempotente por solicitud y tipo", () => {
  const audit = createDecisionAudit(() => 1000);
  const first = audit.record(entry("ses_1", "req_1"));
  const second = audit.record(entry("ses_1", "req_1"));
  assert.equal(first.id, second.id);
  assert.equal(audit.counts("ses_1").autoApproved, 1);
});

test("acota las entradas por sesión", () => {
  const audit = createDecisionAudit(() => 1000);
  for (let index = 0; index < 60; index++) {
    audit.record(entry("ses_1", `req_${index}`));
  }
  assert.equal(audit.listBySession("ses_1", 100).length, 50);
});

test("poda por antigüedad y permite limpiar una sesión", () => {
  let now = 1000;
  const audit = createDecisionAudit(() => now);
  audit.record(entry("ses_1", "req_1"));
  now = 10000;
  audit.record(entry("ses_2", "req_2"));
  audit.prune(5000);
  assert.equal(audit.listBySession("ses_1").length, 0);
  assert.equal(audit.listBySession("ses_2").length, 1);
  audit.clearSession("ses_2");
  assert.equal(audit.listBySession("ses_2").length, 0);
});

test("clearAll vacía todas las sesiones", () => {
  const audit = createDecisionAudit(() => 1000);
  audit.record(entry("ses_1", "req_1"));
  audit.record(entry("ses_2", "req_2"));
  audit.clearAll();
  assert.equal(audit.listBySession("ses_1").length, 0);
  assert.equal(audit.listBySession("ses_2").length, 0);
});
