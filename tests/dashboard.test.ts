/*
 * Pruebas del panel de seguimiento fijado.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { resetLocaleForTests } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";
import { resetConfig } from "../plugins/telegram-bridge-guardian/shared/config.ts";
import { createDashboard } from "../plugins/telegram-bridge-guardian/telegram/services/dashboard.service.ts";

resetLocaleForTests("es", true);

function makeServices(): any {
  const state = {
    sessionID: "ses_1",
    title: "Refactor",
    projectLabel: "proyecto",
    branchName: "main",
    modelName: "deepseek",
    agentName: "build",
    directory: "/tmp",
    parentID: "",
    forkOf: "",
    toolNames: new Map([["1", "edit src/app.ts"]]),
    running: true,
    executing: true,
    lastOutcome: "",
    status: "busy",
    infoBusy: true,
    lastActivityAt: Date.now() - 5000,
    lastIdleAt: 0,
    activeShells: new Map(),
    pendingInbox: new Set(),
    idleBackground: new Map(),
    idleHookSeen: false,
    infoFetchedAt: 0,
    infoFetching: false,
    currentText: "",
    currentTextChunks: [],
    lastCompletedText: "",
    lastCompletedTurn: null,
    runAgentName: "build",
    lastAgentChange: null,
    includePlanContextForCurrentRun: false,
    lastUserRequestText: "",
    lastUserRequestAt: 0,
    runRequestText: "",
    runRequestAt: 0,
    pendingUserRequestByInboxID: new Map(),
    lastOfferedResultText: "",
    lastProgressText: "",
    lastProgressAt: 0,
    inputTokens: 1200,
    outputTokens: 300,
    totalCost: 0.01,
    usageKnown: true,
    completedTasks: 0,
    startedAt: Date.now() - 61000,
    startNoticeTimer: null,
    startNoticeSent: true,
    metadataWarningSent: false,
  };
  const sent: Array<{ text: string; markup?: unknown }> = [];
  const edits: Array<{ id: number; text: string }> = [];
  const pins: number[] = [];
  const unpins: number[] = [];
  const store = new Map<string, unknown>();
  let nextMessageID = 42;
  const services = {
    projectName: "proyecto",
    currentGitBranch: "main",
    isTelegramReady: true,
    isShuttingDown: false,
    abortController: { signal: { aborted: false } },
    sessionStatesByID: new Map([["ses_1", state]]),
    runsByRootSessionID: new Map(),
    pendingPermissionCardsByToken: new Map(),
    pendingFormTitleBySessionID: new Map(),
    startedRequestsByToken: new Map(),
    getActiveSessionID: () => "ses_1",
    displayAgent: (value: string) => value,
    sessionTree: { collectTreeSessionIDs: () => new Set(["ses_1"]) },
    logger: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
    ctx: {
      storage: {
        get: async (key: string) => store.get(key),
        set: async (key: string, value: unknown) => {
          store.set(key, value);
        },
      },
    },
    telegramClient: {
      sendMessageEx: async (text: string, markup?: unknown) => {
        sent.push({ text, markup });
        return { ok: true, messageId: nextMessageID++ };
      },
      sendMessage: async (text: string, markup?: unknown) => {
        sent.push({ text, markup });
        return true;
      },
      editMessageText: async (id: number, text: string) => {
        edits.push({ id, text });
        return { ok: true };
      },
      pinChatMessage: async (id: number) => {
        pins.push(id);
        return true;
      },
      unpinChatMessage: async (id?: number) => {
        unpins.push(id ?? 0);
        return true;
      },
    },
  };
  return { services, sent, edits, pins, unpins, store, state };
}

function addSession(harness: any, sessionID: string, startedAt: number): void {
  const base = harness.state;
  harness.services.sessionStatesByID.set(sessionID, {
    ...base,
    sessionID,
    startedAt,
    title: `Sesión ${sessionID}`,
    toolNames: new Map(),
  });
}

test("publica y fija el panel de una solicitud, y luego lo edita", async () => {
  const harness = makeServices();
  const dashboard = createDashboard(harness.services);

  await dashboard.beginRequest("ses_1", harness.state.startedAt);
  dashboard.stop();
  assert.equal(await dashboard.refresh(true), true);
  assert.equal(harness.sent.length, 1);
  assert.deepEqual(harness.pins, [42]);
  assert.ok([...harness.store.values()].some((value) => String(value).includes("ses_1")));

  assert.equal(await dashboard.refresh(true), true);
  assert.equal(harness.edits.length, 1);
  assert.equal(harness.edits[0].id, 42);
  assert.equal(harness.sent.length, 1);

  dashboard.reset();
  assert.deepEqual(dashboard.registered(), []);
});

test("si el mensaje fijado ya no existe, publica uno nuevo", async () => {
  const harness = makeServices();
  harness.services.telegramClient.editMessageText = async () => ({
    ok: false,
    notFound: true,
  });
  const dashboard = createDashboard(harness.services);

  await dashboard.beginRequest("ses_1", harness.state.startedAt);
  dashboard.stop();
  await dashboard.refresh(true);
  await dashboard.refresh(true);
  assert.equal(harness.sent.length, 2);
  assert.deepEqual(harness.pins, [42, 43]);
  dashboard.stop();
});

test("un fallo transitorio al editar no duplica el panel", async () => {
  const harness = makeServices();
  harness.services.telegramClient.editMessageText = async () => ({ ok: false });
  const dashboard = createDashboard(harness.services);

  await dashboard.beginRequest("ses_1", harness.state.startedAt);
  dashboard.stop();
  await dashboard.refresh(true);
  await dashboard.refresh(true);
  assert.equal(harness.sent.length, 1);
  assert.deepEqual(harness.pins, [42]);
  dashboard.stop();
});

test("el panel resume el estado y las acciones pendientes", async () => {
  const harness = makeServices();
  harness.services.pendingPermissionCardsByToken.set("abcdef0123456789", {
    token: "abcdef0123456789",
    sessionID: "ses_1",
    requestIDs: ["req_1"],
    details: [],
    createdAt: Date.now(),
  });
  const dashboard = createDashboard(harness.services);
  await dashboard.beginRequest("ses_1", harness.state.startedAt);
  dashboard.stop();
  await dashboard.refresh(true);
  const text = harness.sent[0].text;
  assert.match(text, /Esperando permiso/);
  assert.match(text, /edit src\/app\.ts/);
  assert.match(text, /1 permiso/);
  assert.match(text, /Coste/);
  dashboard.stop();
});

test("el panel muestra decisiones y abre la auditoría de autoaprobaciones", async () => {
  const harness = makeServices();
  const entries = [
    {
      id: "abcdef0123456789",
      at: Date.now(),
      sessionID: "ses_1",
      requestID: "req_1",
      kind: "auto-approved" as const,
      action: "bash",
      intent: "Ejecutar los tests",
      summary: "npm test",
      risk: "medio",
      capabilities: ["tests"],
      localDecision: "once/medio",
      llmDecision: "approve",
      llmConfidence: 0.94,
    },
  ];
  harness.services.decisionAudit = {
    counts: () => ({ manualApproved: 2, autoApproved: 1, manualRejected: 0 }),
    listBySession: () => entries,
    get: (id: string) => entries.find((entry) => entry.id === id) || null,
  };
  const dashboard = createDashboard(harness.services);
  await dashboard.beginRequest("ses_1", harness.state.startedAt);
  dashboard.stop();
  await dashboard.refresh(true);
  const text = harness.sent[0].text;
  assert.match(text, /2 manuales/);
  assert.match(text, /1 automáticas/);
  const buttons = JSON.stringify(harness.sent[0].markup || {});
  assert.match(buttons, /dash:auto/);

  harness.sent.length = 0;
  await dashboard.sendAutoApprovals("ses_1");
  const list = harness.sent[0].text;
  assert.match(list, /Ejecutar los tests/);
  assert.match(list, /Autoaprobaciones/);
  assert.doesNotMatch(list, /npm test/);

  harness.sent.length = 0;
  await dashboard.sendAutoApprovalDetail("abcdef0123456789");
  const detail = harness.sent[0].text;
  assert.match(detail, /Autoaprobación/);
  assert.match(detail, /npm test/);
  dashboard.stop();
});

test("el panel enlaza la solicitud original y la auditoría de la petición", async () => {
  const harness = makeServices();
  const auditEntry = {
    id: "abcdef0123456789",
    kind: "manual-approved",
    sessionID: "ses_1",
    requestID: "req_1",
    action: "shell",
    recommendation: "once/medio",
    localDecision: "once/medio",
    localReason: "motivo local",
    summary: "npm test",
    llmModel: "modelo-auditado",
    at: Date.now(),
  };
  harness.services.auditLog = {
    listBySession: () => [auditEntry],
    get: (id: string) => (id === auditEntry.id ? auditEntry : null),
  };
  const dashboard = createDashboard(harness.services);
  await dashboard.beginRequest("ses_1", harness.state.startedAt, "abcdef0123456789");
  dashboard.stop();
  await dashboard.refresh(true);
  const buttons = JSON.stringify(harness.sent[0].markup || {});
  assert.match(buttons, /request:abcdef0123456789/);
  assert.match(buttons, /dash:auto/);

  harness.sent.length = 0;
  await dashboard.sendDetails("ses_1");
  const details = JSON.stringify(harness.sent[0].markup || {});
  assert.match(details, /request:abcdef0123456789/);

  harness.sent.length = 0;
  await dashboard.sendRequestAudit("ses_1");
  assert.match(harness.sent[0].text, /Auditoría de la petición/);
  assert.match(harness.sent[0].text, /aprobar una vez|approve once/);
  const auditButtons = JSON.stringify(harness.sent[0].markup || {});
  assert.match(auditButtons, /auditd:abcdef0123456789/);

  harness.sent.length = 0;
  await dashboard.sendRequestAuditDetail("abcdef0123456789");
  assert.match(harness.sent[0].text, /Detalle de la decisión/);
  assert.match(harness.sent[0].text, /npm test/);
  assert.match(harness.sent[0].text, /motivo local/);
  assert.match(harness.sent[0].text, /modelo-auditado/);
  dashboard.stop();
});

test("la auditoría pagina los botones y conserva el offset", async () => {
  const harness = makeServices();
  const entries = Array.from({ length: 21 }, (_, index) => ({
    id: index.toString(16).padStart(16, "0"),
    kind: "manual-approved" as const,
    sessionID: "ses_1",
    requestID: `req_${index}`,
    action: "shell",
    recommendation: "once/medio",
    localDecision: "once/medio",
    at: Date.now(),
  }));
  harness.services.auditLog = {
    listBySession: () => entries,
    get: (id: string) => entries.find((entry) => entry.id === id) || null,
  };
  const dashboard = createDashboard(harness.services);
  await dashboard.sendRequestAudit("ses_1", undefined, 9);
  const text = harness.sent[0].text;
  assert.match(text, /10\./);
  const buttons = JSON.stringify(harness.sent[0].markup || {});
  assert.match(buttons, /auditp:ses_1:0/);
  assert.match(buttons, /auditp:ses_1:18/);

  harness.sent.length = 0;
  await dashboard.sendRequestAuditDetail(entries[10]!.id);
  const detailButtons = JSON.stringify(harness.sent[0].markup || {});
  assert.match(detailButtons, /auditp:ses_1:9/);
  dashboard.stop();
});

test("la auditoría vuelve a la última página desde el detalle", async () => {
  const harness = makeServices();
  const entries = Array.from({ length: 27 }, (_, index) => ({
    id: index.toString(16).padStart(16, "0"),
    kind: "manual-approved" as const,
    sessionID: "ses_1",
    requestID: `req_${index}`,
    action: "shell",
    recommendation: "once/medio",
    localDecision: "once/medio",
    at: Date.now(),
  }));
  harness.services.auditLog = {
    listBySession: () => entries,
    get: (id: string) => entries.find((entry) => entry.id === id) || null,
  };
  const dashboard = createDashboard(harness.services);
  await dashboard.sendRequestAudit("ses_1", undefined, 18);
  assert.match(harness.sent[0].text, /19\./);
  const buttons = JSON.stringify(harness.sent[0].markup || {});
  assert.match(buttons, /auditp:ses_1:9/);
  assert.doesNotMatch(buttons, /auditp:ses_1:27/);

  harness.sent.length = 0;
  await dashboard.sendRequestAuditDetail(entries[20]!.id);
  const detailButtons = JSON.stringify(harness.sent[0].markup || {});
  assert.match(detailButtons, /auditp:ses_1:18/);
  dashboard.stop();
});

test("una nueva solicitud desfija el panel anterior y fija el nuevo", async () => {
  const harness = makeServices();
  const dashboard = createDashboard(harness.services);

  await dashboard.beginRequest("ses_1", 1000);
  dashboard.stop();
  await dashboard.refresh(true);
  assert.deepEqual(harness.pins, [42]);

  await dashboard.finalizeRequest("ses_1", 1000);
  assert.match(harness.edits.at(-1)?.text || "", /Solicitud finalizada/);

  await dashboard.beginRequest("ses_1", 2000);
  dashboard.stop();
  await dashboard.refresh(true);
  assert.deepEqual(harness.unpins, [42]);
  assert.deepEqual(harness.pins, [42, 43]);
  assert.equal(harness.sent.length, 2);

  const registered = dashboard.registered();
  assert.equal(registered.length, 2);
  assert.equal(registered[0].finalized, true);
  assert.equal(registered[1].finalized, false);
  dashboard.stop();
});

test("varias sesiones mantienen dashboards independientes", async () => {
  const harness = makeServices();
  const started = Date.now() - 1000;
  harness.state.startedAt = started;
  addSession(harness, "ses_2", started + 10);
  const dashboard = createDashboard(harness.services);

  await dashboard.beginRequest("ses_1", started);
  dashboard.stop();
  await dashboard.refresh(true);
  await dashboard.beginRequest("ses_2", started + 10);
  dashboard.stop();
  await dashboard.refresh(true);

  assert.equal(harness.sent.length, 2);
  assert.deepEqual(harness.pins, [42, 43]);
  const editsBefore = harness.edits.length;
  await dashboard.refresh(true);
  assert.equal(harness.edits.length, editsBefore + 2);
  assert.deepEqual(
    harness.edits.slice(-2).map((edit: { id: number }) => edit.id).sort(),
    [42, 43],
  );
  dashboard.stop();
});

test("una solicitud finalizada conserva su estado y no se vuelve a editar", async () => {
  const harness = makeServices();
  const dashboard = createDashboard(harness.services);
  await dashboard.beginRequest("ses_1", harness.state.startedAt);
  dashboard.stop();
  await dashboard.refresh(true);
  await dashboard.finalizeRequest("ses_1", harness.state.startedAt);
  const editsAfterFinalize = harness.edits.length;
  await dashboard.refresh(true);
  assert.equal(harness.edits.length, editsAfterFinalize);
  assert.equal(dashboard.registered()[0].finalized, true);
  dashboard.stop();
});

test("el registro persiste y desfija el panel anterior tras reiniciar", async () => {
  const harness = makeServices();
  const first = createDashboard(harness.services);
  await first.beginRequest("ses_1", 1000);
  first.stop();
  await first.refresh(true);
  first.stop();

  const second = createDashboard(harness.services);
  await second.beginRequest("ses_1", 2000);
  second.stop();
  await second.refresh(true);
  assert.deepEqual(harness.unpins, [42]);
  assert.equal(harness.sent.length, 2);
  second.stop();
});

test("el límite de paneles fijados desfija el más antiguo", async () => {
  resetConfig({ TELEGRAM_DASHBOARD_MAX_PINNED: "1" } as any);
  try {
    const harness = makeServices();
    const started = Date.now() - 1000;
    harness.state.startedAt = started;
    addSession(harness, "ses_2", started + 10);
    const dashboard = createDashboard(harness.services);

    await dashboard.beginRequest("ses_1", started);
    dashboard.stop();
    await dashboard.refresh(true);
    await dashboard.beginRequest("ses_2", started + 10);
    dashboard.stop();
    await dashboard.refresh(true);
    assert.ok(harness.unpins.includes(42));
    dashboard.stop();
  } finally {
    resetConfig({} as any);
  }
});

test("un fallo al fijar no impide publicar el dashboard", async () => {
  const harness = makeServices();
  harness.services.telegramClient.pinChatMessage = async () => false;
  const dashboard = createDashboard(harness.services);
  await dashboard.beginRequest("ses_1", harness.state.startedAt);
  dashboard.stop();
  assert.equal(await dashboard.refresh(true), true);
  assert.equal(harness.sent.length, 1);
  assert.equal(dashboard.registered()[0].pinned, false);
  dashboard.stop();
});

test("tras reiniciar sin estado de sesión, la nueva solicitud desfija el panel persistido", async () => {
  const harness = makeServices();
  const first = createDashboard(harness.services);
  await first.beginRequest("ses_1", 1000);
  first.stop();
  await first.refresh(true);
  first.stop();

  const restarted = {
    ...harness.services,
    sessionStatesByID: new Map(),
    getActiveSessionID: () => "",
  };
  const second = createDashboard(restarted);
  await second.beginRequest("ses_1", 2000);
  second.stop();
  assert.deepEqual(harness.unpins, [42]);
  second.stop();
});
