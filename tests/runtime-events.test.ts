/*
 * Pruebas de normalización de eventos de OpenCode al contrato común.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeOpenCodeEvent } from "../plugins/telegram-bridge-guardian/opencode/adapters/event-normalizer.ts";
import { OpenCodeRuntime } from "../plugins/telegram-bridge-guardian/opencode/adapters/runtime.adapter.ts";
import { RuntimeEventRouter } from "../plugins/telegram-bridge-guardian/opencode/runtime-event-router.ts";

test("un permiso se normaliza con requestID y sesión", () => {
  const event = normalizeOpenCodeEvent(
    "permission.asked",
    { requestID: "req_1", action: "bash", command: "rm -rf /tmp/x" },
    "ses_1",
  );
  assert.equal(event.type, "permission.requested");
  if (event.type !== "permission.requested") return;
  assert.equal(event.request.requestID, "req_1");
  assert.equal(event.request.sessionID, "ses_1");
  assert.equal(event.request.action, "bash");
});

test("una ejecución correcta se normaliza como run.finished", () => {
  const event = normalizeOpenCodeEvent("session.execution.succeeded", {}, "ses_1");
  assert.deepEqual(event, { type: "run.finished", sessionID: "ses_1", outcome: "succeeded", text: undefined });
});

test("un evento desconocido no se pierde", () => {
  const event = normalizeOpenCodeEvent("session.futuro", { a: 1 }, "ses_1");
  assert.equal(event.type, "unknown");
  if (event.type !== "unknown") return;
  assert.equal(event.rawType, "session.futuro");
});

test("el uso y el modelo se normalizan", () => {
  const usage = normalizeOpenCodeEvent(
    "session.usage.updated",
    { inputTokens: 10, outputTokens: 20, totalCost: 0.5 },
    "ses_1",
  );
  assert.equal(usage.type, "usage.updated");
  if (usage.type !== "usage.updated") return;
  assert.equal(usage.inputTokens, 10);
  assert.equal(usage.cost, 0.5);

  const model = normalizeOpenCodeEvent("session.model.selected", { model: "m1" }, "ses_1");
  assert.deepEqual(model, { type: "model.changed", sessionID: "ses_1", model: "m1" });
});

test("el runtime normaliza un evento nativo y lo entrega al handler", async () => {
  const runtime = new OpenCodeRuntime({ workspaceRoot: "/tmp", ctx: {} } as any);
  let received: any;
  await runtime.start(async (event) => {
    received = event;
  });
  await runtime.ingest({ type: "session.execution.succeeded", data: { text: "ok" } });
  assert.equal(received.type, "run.finished");
  assert.equal(received.outcome, "succeeded");
  await runtime.stop();
});

test("el router delega el evento normalizado en el despachador", async () => {
  const seen: any[] = [];
  const router = new RuntimeEventRouter(async (event) => {
    seen.push(event);
  });
  const event = normalizeOpenCodeEvent(
    "session.execution.failed",
    { error: { message: "x" } },
    "ses_1",
  );
  await router.handle(event);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].type, "run.finished");
  assert.equal(seen[0].outcome, "failed");
});

test("los eventos complejos conservan los campos que necesita el dominio", () => {
  const step = normalizeOpenCodeEvent(
    "session.step.started",
    { model: "m1", agent: "build" },
    "ses_1",
  );
  assert.equal(step.type, "step");
  if (step.type !== "step") return;
  assert.equal(step.model, "m1");
  assert.equal(step.agent, "build");

  // OpenCode 2.4+ entrega el modelo como objeto {id, providerID, variant}.
  const structuredStep = normalizeOpenCodeEvent(
    "session.step.started",
    {
      model: { id: "deepseek-v4.1-flash", providerID: "opencode", variant: "high" },
      agent: "build",
    },
    "ses_1",
  );
  assert.equal(structuredStep.type, "step");
  if (structuredStep.type !== "step") return;
  assert.equal(structuredStep.model, "opencode/deepseek-v4.1-flash#high");
  assert.equal(structuredStep.agent, "build");

  const structuredModel = normalizeOpenCodeEvent(
    "session.model.selected",
    { model: { id: "m2", providerID: "proveedor" } },
    "ses_1",
  );
  assert.equal(structuredModel.type, "model.changed");
  if (structuredModel.type !== "model.changed") return;
  assert.equal(structuredModel.model, "proveedor/m2");

  const shell = normalizeOpenCodeEvent(
    "session.shell.started",
    { shell: { id: "sh1", command: "npm test", cwd: "/tmp" } },
    "ses_1",
  );
  assert.equal(shell.type, "shell");
  if (shell.type !== "shell") return;
  assert.equal(shell.shellID, "sh1");
  assert.equal(shell.cwd, "/tmp");

  const form = normalizeOpenCodeEvent("form.cancelled", { formID: "f1" }, "ses_1");
  assert.equal(form.type, "form.resolved");
  if (form.type !== "form.resolved") return;
  assert.equal(form.outcome, "cancelled");
});
