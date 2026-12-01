/*
 * Pruebas del registro de auditoría de decisiones sensibles.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createAuditLog } from "../plugins/telegram-bridge-guardian/opencode/services/audit.service.ts";

test("registra y lista las decisiones más recientes primero", () => {
  const log = createAuditLog(() => 1000);
  log.record({ kind: "auto-approved", sessionID: "ses_1", requestID: "req_1", commandHash: "abcdef123456" });
  log.record({ kind: "auto-denied", sessionID: "ses_2", reason: "NO del LLM" });
  const entries = log.list(10);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].kind, "auto-denied");
  assert.equal(entries[1].kind, "auto-approved");
});

test("asigna un id estable y permite recuperar la entrada por id", () => {
  const log = createAuditLog(() => 1000);
  const stored = log.record({
    kind: "manual-approved",
    sessionID: "ses_1",
    requestID: "req_1",
    summary: "npm test",
  });
  assert.match(stored.id, /^[a-f0-9]{16}$/);
  assert.equal(log.get(stored.id)?.summary, "npm test");
  assert.equal(log.get("0000000000000000"), null);
});

test("el formato no incluye el comando completo y muestra el hash corto", () => {
  const log = createAuditLog(() => 1000);
  log.record({
    kind: "auto-approved",
    sessionID: "ses_1",
    requestID: "req_1",
    commandHash: "abcdef1234567890",
    capabilities: ["fs.read"],
    reason: "política",
  });
  const text = log.format();
  assert.match(text, /auto-approved/);
  assert.match(text, /abcdef123456/);
  assert.match(text, /read files|leer archivos/);
  assert.doesNotMatch(text, /rm -rf/);
});

test("el audit de la solicitud se vacía sin perder el historial de políticas", () => {
  const log = createAuditLog(() => 1000);
  log.record({ kind: "auto-approved", sessionID: "ses_1" });
  log.recordPolicy({ kind: "policy-change", reason: "on read" });
  assert.match(log.format(), /auto-approved/);
  assert.doesNotMatch(log.format(), /policy-change/);
  log.clear();
  assert.doesNotMatch(log.format(), /auto-approved/);
  assert.match(log.formatPolicy(), /Policy change|Cambio de política/);
  assert.match(log.formatPolicy(), /on read/);
});

test("lista y limpia solo las decisiones de una sesión", () => {
  const log = createAuditLog(() => 1000);
  log.record({ kind: "auto-approved", sessionID: "ses_1", requestID: "req_1" });
  log.record({ kind: "manual-rejected", sessionID: "ses_2", requestID: "req_2" });
  log.record({ kind: "manual-approved", sessionID: "ses_1", requestID: "req_3" });
  assert.deepEqual(
    log.listBySession("ses_1").map((entry) => entry.requestID),
    ["req_3", "req_1"],
  );
  log.clearSession("ses_1");
  assert.equal(log.listBySession("ses_1").length, 0);
  assert.equal(log.listBySession("ses_2").length, 1);
});

test("mantiene un límite de entradas y se puede limpiar", () => {
  const log = createAuditLog(() => 1000);
  for (let index = 0; index < 250; index += 1) {
    log.record({ kind: "manual", sessionID: `ses_${index}` });
  }
  assert.equal(log.list(500).length, 200);
  assert.match(log.list(1)[0].sessionID, /ses_249/);
  log.clear();
  assert.equal(log.list().length, 0);
});
