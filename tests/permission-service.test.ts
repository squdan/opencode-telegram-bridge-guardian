/*
 * Pruebas de la tarjeta de permiso manual y de sus metadatos de seguridad.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createHash } from "node:crypto";
import {
  createPermissionManager,
  isPermissionNotFound,
} from "../plugins/telegram-bridge-guardian/opencode/services/permission.service.ts";
import { resetConfig } from "../plugins/telegram-bridge-guardian/shared/config.ts";
import { setLocale } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";
import { createTelegramNotificationPort } from "../plugins/telegram-bridge-guardian/telegram/adapters/notification.adapter.ts";
import { makeFakeChannel } from "./support/fake-channel.ts";

// Los textos de estas pruebas están en castellano.
setLocale("es", true);

function makeServices(workspace: string, sent: Array<{ text: string; markup?: any }>): any {
  return {
    workspaceRoot: workspace,
    projectName: "proyecto",
    currentGitBranch: "main",
    isTelegramReady: true,
    isShuttingDown: false,
    telegramBootstrapFailedPermanently: false,
    abortController: { signal: { aborted: false } },
    logger: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
    capturedToolInputsBySessionAndCall: new Map(),
    streamingToolInputBuffersBySessionAndCall: new Map(),
    pendingPermissionCardsByToken: new Map(),
    permissionCardTokenByRequest: new Map(),
    permissionCardTokenByGroupKey: new Map(),
    sessionStatesByID: new Map(),
    formatter: { header: (title: string) => `== ${title} ==` },
    sessionTree: { invalidatePermissionListCache: () => undefined },
    autoApproval: { isEnabled: () => false },
    llmAnalysis: { canAnalyze: () => false },
    sessionWorkspace: { isAllowed: async () => true },
    auditLog: { record: () => undefined },
    telegramClient: {
      sendMessage: async (text: string, markup?: any) => {
        sent.push({ text, markup });
        return true;
      },
    },
    notifications: createTelegramNotificationPort(),
    channel: makeFakeChannel(sent),
    displayAgent: (value: string) => value,
    getOrCreateSessionState: () => ({ sessionID: "ses_1" }),
    ctx: {
      session: {
        get: async () => ({ id: "ses_1", location: { directory: workspace } }),
      },
    },
  };
}

function makeAutoApproveServices(
  workspace: string,
  sent: Array<{ text: string; markup?: any }>,
): {
  services: any;
  audits: any[];
  decisions: any[];
  outcomes: string[];
  evaluations: any[];
  autoApproved: Promise<void>;
  autoCardSent: Promise<void>;
} {
  const services = makeServices(workspace, sent);
  const audits: any[] = [];
  const decisions: any[] = [];
  const outcomes: string[] = [];
  const evaluations: any[] = [];
  let notifyAutoApproved: (() => void) | undefined;
  let notifyCard: (() => void) | undefined;
  const autoApproved = new Promise<void>((resolve) => {
    notifyAutoApproved = resolve;
  });
  const autoCardSent = new Promise<void>((resolve) => {
    notifyCard = resolve;
  });

  services.telegramClient.sendMessage = async (text: string, markup?: any) => {
    sent.push({ text, markup });
    if (/Permiso autoaprobado/i.test(text)) notifyCard?.();
    return true;
  };
  const baseChannel = services.channel;
  services.channel = {
    ...baseChannel,
    send: async (message: any) => {
      if (/Permiso autoaprobado/i.test(message.text)) notifyCard?.();
      return baseChannel.send(message);
    },
  };
  services.decidedPermissionSnapshotsByID = new Map();
  services.autoApproval = {
    isEnabled: () => true,
    precheck: () => ({ decision: "approve", reason: "precheck superado" }),
    evaluate: async (input: any) => {
      evaluations.push(input);
      return {
        kind: "approve",
        assessment: {
          decision: "approve",
          confidence: 0.95,
          capabilities: [],
          commandHash: input.commandHash,
          reason: "seguro",
        },
      };
    },
    modelLabel: () => "modelo-llm",
  };
  services.llmAnalysis = { canAnalyze: () => true };
  services.ctx.permission = {
    get: async ({ requestID, sessionID }: any) => ({ requestID, sessionID }),
    reply: async () => undefined,
  };
  services.auditLog = {
    record: async (entry: any) => {
      audits.push(entry);
      if (entry.kind === "auto-approved") notifyAutoApproved?.();
    },
  };
  services.decisionAudit = {
    record: (entry: any) => {
      decisions.push(entry);
      return { id: "dec_auto_1" };
    },
  };
  services.permissionReport = {
    recordDecision: (_sessionID: string, _requestID: string, outcome: string) => {
      outcomes.push(outcome);
    },
  };

  return {
    services,
    audits,
    decisions,
    outcomes,
    evaluations,
    autoApproved,
    autoCardSent,
  };
}

async function waitFor(promise: Promise<void>, ms = 1000): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      promise,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function announceAutoApproval(
  manager: any,
  autoApproved: Promise<void>,
): Promise<void> {
  await manager.announcePendingPermission(
    {
      requestID: "req_auto",
      sessionID: "ses_1",
      action: "read",
      resources: ["README.md"],
      save: ["read:README.md"],
    },
    "ses_1",
  );
  await waitFor(autoApproved);
}

test("solo un error de permiso no encontrado cuenta como solicitud resuelta", () => {
  assert.equal(isPermissionNotFound(new Error("session not found")), false);
  assert.equal(isPermissionNotFound(new Error("model not found")), false);
  assert.equal(isPermissionNotFound(new Error("404")), false);
  assert.equal(
    isPermissionNotFound(new Error("permission request not found")),
    true,
  );
  assert.equal(
    isPermissionNotFound(Object.assign(new Error("fallo"), { code: "PERMISSION_NOT_FOUND" })),
    true,
  );
});

test("la autoaprobación envía al LLM el comando redactado y su hash coincide", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-secret-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const harness = makeAutoApproveServices(workspace, sent);
  try {
    const manager = createPermissionManager(harness.services);
    const secret = "CLAVE_SINTETICA_QUE_NO_DEBE_SALIR";
    await manager.announcePendingPermission(
      {
        requestID: "req_secret",
        sessionID: "ses_1",
        action: "bash",
        command: `API_TOKEN=${secret} npm test`,
        resources: [],
      },
      "ses_1",
    );
    await waitFor(harness.autoApproved);
    const input = harness.evaluations[0];
    assert.ok(input, "no se llamó a la evaluación LLM");
    assert.doesNotMatch(String(input.command), new RegExp(secret));
    assert.equal(
      input.commandHash,
      createHash("sha256").update(String(input.command)).digest("hex"),
    );
    manager.removePendingPermission(
      [...harness.services.pendingPermissionCardsByToken.keys()][0],
    );
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("la tarjeta manual incluye resumen, recomendación y capacidades", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const services = makeServices(workspace, sent);
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_1",
        sessionID: "ses_1",
        action: "read",
        resources: ["README.md"],
        save: ["read:README.md"],
      },
      "ses_1",
    );
    const token = [...services.pendingPermissionCardsByToken.keys()][0];
    assert.ok(token);
    await manager.deliverPermissionCard(token);
    const text = sent.map((item) => item.text).join("\n");
    assert.match(text, /Permiso/);
    assert.match(text, /Leer archivos concretos/);
    assert.doesNotMatch(text, /README\.md/);
    assert.match(text, /Riesgo/);
    assert.match(text, /Recomendación/);
    assert.match(text, /leer archivos/);
    assert.doesNotMatch(text, /\{"|"requestID"/);
    assert.doesNotMatch(text, /La autoaprobación no aprobó automáticamente/);
    assert.doesNotMatch(text, /Las decisiones se entregan individualmente/);
    assert.doesNotMatch(text, /La recepción de una decisión no significa/);
    manager.removePendingPermission(token);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("un patrón de «Siempre» de shell no se analiza como recurso ni como unknown", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const services = makeServices(workspace, sent);
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_pattern",
        sessionID: "ses_1",
        action: "bash",
        command: "npm test",
        pattern: "npm test *",
        save: ["npm test *"],
      },
      "ses_1",
    );
    const token = [...services.pendingPermissionCardsByToken.keys()][0];
    const pending = services.pendingPermissionCardsByToken.get(token);
    assert.ok(pending);
    assert.ok(!pending.details[0].capabilities.includes("unknown"));
    assert.ok(!pending.details[0].capabilityReasons?.some((reason: string) => /patrones o rutas dinámicas/.test(reason)));
    await manager.deliverPermissionCard(token);
    const card = sent.map((item) => item.text).join("\n");
    assert.doesNotMatch(card, /patrones o rutas dinámicas/);
    assert.doesNotMatch(card, /npm test/);
    manager.removePendingPermission(token);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("con autoaprobación activa se muestra la decisión local, la del LLM y el motivo del bloqueo", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const services = makeServices(workspace, sent);
  services.autoApproval = {
    isEnabled: () => true,
    precheck: () => ({
      decision: "manual",
      reason: "el comando accede fuera del workspace",
      blockedCapabilities: ["outside.workspace"],
    }),
    evaluate: async () => ({
      kind: "manual",
      reason: "el comando accede fuera del workspace",
      assessment: {
        decision: "approve",
        confidence: 0.96,
        capabilities: ["fs.read"],
        commandHash: "hash",
        reason: "el comando solo lee el README",
      },
    }),
    modelLabel: () => "modelo-llm",
  };
  services.llmAnalysis = { canAnalyze: () => true };
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_llm",
        sessionID: "ses_1",
        action: "bash",
        command: "cat README.md",
        cwd: "~",
        save: [],
      },
      "ses_1",
    );
    const token = [...services.pendingPermissionCardsByToken.keys()][0];
    await new Promise((resolve) => setTimeout(resolve, 20));
    await manager.deliverPermissionCard(token);
    const card = sent.map((item) => item.text).join("\n");
    assert.match(card, /denegar/i);
    assert.match(card, /🧠 LLM: ✅ aprobar · confianza 96%/);
    assert.match(card, /No autoaprobado: el comando accede fuera del workspace/);
    assert.doesNotMatch(card, /Motivo del LLM/);

    await manager.sendDetails(token);
    const details = sent[sent.length - 1]?.text || "";
    assert.match(details, /Motivo del LLM: el comando solo lee el README/);
    assert.match(details, /Capacidades bloqueantes: fuera del workspace/);
    assert.match(details, /Análisis: .*cwd fuera del workspace/);
    manager.removePendingPermission(token);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("la tarjeta explica por qué proc.exec y outside.workspace no se autoaprueban", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const services = makeServices(workspace, sent);
  services.autoApproval = {
    isEnabled: () => true,
    precheck: () => ({
      decision: "manual",
      reason: "capacidades fuera de la política: proc.exec, outside.workspace",
      blockedCapabilities: ["proc.exec", "outside.workspace"],
    }),
    evaluate: async () => ({ kind: "manual", reason: "sin evaluación" }),
    modelLabel: () => "modelo-llm",
  };
  services.llmAnalysis = { canAnalyze: () => true };
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_hints",
        sessionID: "ses_1",
        action: "bash",
        command: "python3 - <<'PY'\nprint('hola')\nPY\nPATH=/home/usuario/bin:$PATH npm test",
        save: [],
      },
      "ses_1",
    );
    const token = [...services.pendingPermissionCardsByToken.keys()][0];
    await new Promise((resolve) => setTimeout(resolve, 20));
    await manager.deliverPermissionCard(token);
    await manager.sendDetails(token);
    const text = sent.map((item) => item.text).join("\n");
    assert.match(text, /requiere la categoría bash/);
    assert.match(text, /GUARDIAN_SAFE_PATHS/);
    manager.removePendingPermission(token);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("un cwd fuera del workspace bloquea la autoaprobación y se muestra", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const services = makeServices(workspace, sent);
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_cwd",
        sessionID: "ses_1",
        action: "bash",
        command: "cat README.md",
        cwd: "~",
        save: ["bash:cat README.md"],
      },
      "ses_1",
    );
    const token = [...services.pendingPermissionCardsByToken.keys()][0];
    await manager.deliverPermissionCard(token);
    const card = sent.map((item) => item.text).join("\n");
    assert.match(card, /denegar/i);
    assert.match(card, /fuera del workspace/);
    await manager.sendDetails(token);
    const details = sent[sent.length - 1]?.text || "";
    assert.match(details, /cwd|Directorio/);
    manager.removePendingPermission(token);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("una ruta sensible no se presenta como lectura segura", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const services = makeServices(workspace, sent);
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_2",
        sessionID: "ses_1",
        action: "read",
        resources: [".env"],
        save: [],
      },
      "ses_1",
    );
    const token = [...services.pendingPermissionCardsByToken.keys()][0];
    await manager.deliverPermissionCard(token);
    const card = sent.map((item) => item.text).join("\n");
    assert.match(card, /denegar/i);
    assert.match(card, /secretos/);
    await manager.sendDetails(token);
    const details = sent[sent.length - 1]?.text || "";
    assert.match(details, /ruta sensible/);
    manager.removePendingPermission(token);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("la tarjeta explica por qué la autoaprobación no evalúa el permiso", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const services = makeServices(workspace, sent);
  services.autoApproval = {
    isEnabled: () => false,
    inactiveReason: () => "desactivada por el usuario o al arrancar",
  };
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_inactive",
        sessionID: "ses_1",
        action: "read",
        resources: ["README.md"],
        save: ["read:README.md"],
      },
      "ses_1",
    );
    const token = [...services.pendingPermissionCardsByToken.keys()][0];
    await manager.deliverPermissionCard(token);
    const text = sent.map((item) => item.text).join("\n");
    assert.match(text, /Autoaprobación inactiva/);
    assert.match(text, /desactivada por el usuario o al arrancar/);
    assert.doesNotMatch(text, /Decisión LLM/);
    manager.removePendingPermission(token);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("una solicitud aprobada conserva sus detalles después de retirar la tarjeta", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const services = makeServices(workspace, sent);
  const detailID = "abcdef0123456789";
  services.decidedPermissionSnapshotsByID = new Map();
  services.auditLog = { record: async () => undefined };
  services.decisionAudit = { record: () => ({ id: detailID }) };
  services.llmAnalysis = { canAnalyze: () => true };
  services.ctx.permission = {
    get: async () => ({ requestID: "req_1", sessionID: "ses_1" }),
    reply: async () => undefined,
  };
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_1",
        sessionID: "ses_1",
        action: "read",
        resources: ["README.md"],
        save: ["read:README.md"],
      },
      "ses_1",
    );
    const token = [...services.pendingPermissionCardsByToken.keys()][0];
    await manager.deliverPermissionCard(token);
    const decided = await manager.submitPermissionDecision(token, "once");
    assert.equal(decided, true);
    assert.equal(services.pendingPermissionCardsByToken.size, 0);
    assert.ok(services.decidedPermissionSnapshotsByID.has(detailID));
    assert.equal(manager.resolvePermission(detailID)?.requestIDs[0], "req_1");

    // No caduca por tiempo: solo se borra al empezar otra petición o al parar.
    const snapshot = services.decidedPermissionSnapshotsByID.get(detailID);
    snapshot.decidedAt = Date.now() - 24 * 60 * 60 * 1000;
    manager.pruneExpiredPermissions();
    assert.ok(services.decidedPermissionSnapshotsByID.has(detailID));

    const decisionCard = sent.find((item) => /Permiso aprobado/i.test(item.text));
    const decisionButtons = (decisionCard?.markup?.inline_keyboard || []).flat();
    assert.ok(
      decisionButtons.some((button: any) => button.callback_data === `permcmd:${detailID}:0`),
    );
    assert.ok(
      decisionButtons.some((button: any) => button.callback_data === `analyze:${detailID}`),
    );
    assert.ok(
      decisionButtons.some((button: any) => button.callback_data === `permdetail:${detailID}`),
    );

    await manager.sendDetails(detailID);
    const details = sent[sent.length - 1]?.text || "";
    assert.match(details, /Detalles del permiso/);
    assert.match(details, /Hash del comando/);
    assert.match(details, new RegExp(`ID de decisión: ${detailID}`));
    const detailButtons = (sent[sent.length - 1]?.markup?.inline_keyboard || []).flat();
    assert.ok(detailButtons.some((button: any) => button.callback_data === `analyze:${detailID}`));
    assert.ok(detailButtons.some((button: any) => button.callback_data === `permcmd:${detailID}:0`));
    assert.ok(
      !detailButtons.some((button: any) => button.callback_data.startsWith("perm:")),
    );
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("las solicitudes y decisiones se registran para el informe final", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const services = makeServices(workspace, sent);
  const calls: Array<{ kind: string; requestID?: string; outcome?: string }> = [];
  services.decidedPermissionSnapshotsByID = new Map();
  services.auditLog = { record: async () => undefined };
  services.decisionAudit = { record: () => ({ id: "abcdef0123456789" }) };
  services.permissionReport = {
    recordRequest: (_sessionID: string, detail: any) =>
      calls.push({ kind: "request", requestID: detail.requestID }),
    recordEvaluation: (_sessionID: string, detail: any) =>
      calls.push({ kind: "evaluation", requestID: detail.requestID }),
    recordDecision: (_sessionID: string, requestID: string, outcome: string) =>
      calls.push({ kind: "decision", requestID, outcome }),
  };
  services.ctx.permission = {
    get: async () => ({ requestID: "req_report", sessionID: "ses_1" }),
    reply: async () => undefined,
  };
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_report",
        sessionID: "ses_1",
        action: "read",
        resources: ["README.md"],
        save: ["read:README.md"],
      },
      "ses_1",
    );
    const token = [...services.pendingPermissionCardsByToken.keys()][0];
    await manager.deliverPermissionCard(token);
    await manager.submitPermissionDecision(token, "once");

    assert.ok(calls.some((call) => call.kind === "request" && call.requestID === "req_report"));
    assert.ok(
      calls.some(
        (call) =>
          call.kind === "decision" &&
          call.requestID === "req_report" &&
          call.outcome === "manual-approved",
      ),
    );
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("un bloqueo de política se registra como blocked, no como failed", async () => {
  resetConfig({} as any);
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const { services, outcomes } = makeAutoApproveServices(workspace, sent);
  services.autoApproval.evaluate = async () => ({
    kind: "manual",
    reason: "unknown con confianza insuficiente",
    blocked: true,
  });
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_policy_blocked",
        sessionID: "ses_1",
        action: "read",
        resources: ["README.md"],
        save: ["read:README.md"],
      },
      "ses_1",
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(outcomes.includes("blocked"), outcomes.join(","));
    assert.ok(!outcomes.includes("failed"), outcomes.join(","));
    const detail = services.pendingPermissionCardsByToken.get(
      [...services.pendingPermissionCardsByToken.keys()][0],
    )?.details[0];
    assert.equal(detail?.autoStatus, "blocked");
    assert.equal(detail?.autoReason, "unknown con confianza insuficiente");
  } finally {
    resetConfig({} as any);
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("un veto del LLM es consultivo y no se registra como denegación automática", async () => {
  resetConfig({} as any);
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const { services, audits, outcomes } = makeAutoApproveServices(workspace, sent);
  let replies = 0;
  services.ctx.permission.reply = async () => {
    replies += 1;
  };
  services.autoApproval.evaluate = async () => ({
    kind: "deny",
    reason: "parece peligroso",
    assessment: {
      decision: "deny",
      confidence: 0.9,
      capabilities: [],
      commandHash: "hash",
      reason: "parece peligroso",
    },
  });
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_llm_deny",
        sessionID: "ses_1",
        action: "read",
        resources: ["README.md"],
        save: ["read:README.md"],
      },
      "ses_1",
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(outcomes.includes("auto-denied"), false);
    assert.equal(audits.some((entry) => entry.kind === "auto-denied"), false);
    assert.equal(replies, 0);
    const pending = services.pendingPermissionCardsByToken.get(
      [...services.pendingPermissionCardsByToken.keys()][0],
    );
    assert.equal(pending?.details[0]?.autoStatus, "advisory");
    const card = sent.map((item) => item.text).join("\n");
    assert.match(card, /recomienda rechazar|decide manualmente/i);
  } finally {
    resetConfig({} as any);
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("la autoaprobación no se notifica por defecto pero sí se contabiliza", async () => {
  resetConfig({} as any);
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const { services, audits, decisions, outcomes, autoApproved } = makeAutoApproveServices(
    workspace,
    sent,
  );
  try {
    const manager = createPermissionManager(services);
    await announceAutoApproval(manager, autoApproved);

    assert.equal(sent.filter((item) => /Permiso autoaprobado/i.test(item.text)).length, 0);
    assert.ok(audits.some((entry) => entry.kind === "auto-approved"));
    assert.ok(decisions.some((entry) => entry.kind === "auto-approved"));
    assert.ok(outcomes.includes("auto-approved"));
    assert.equal(services.pendingPermissionCardsByToken.size, 0);
  } finally {
    resetConfig({} as any);
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("un fallo interno de autoaprobación se registra como error y queda manual", async () => {
  resetConfig({} as any);
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const { services } = makeAutoApproveServices(workspace, sent);
  try {
    let logError: (() => void) | undefined;
    const logged = new Promise<void>((resolve) => {
      logError = resolve;
    });
    services.autoApproval.evaluate = async () => {
      throw new Error("fallo interno de prueba");
    };
    services.logger.error = (message: string, error: unknown) => {
      if (/autoaprobación/.test(message) && String(error).includes("fallo interno de prueba")) {
        logError?.();
      }
    };
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_auto",
        sessionID: "ses_1",
        action: "read",
        resources: ["README.md"],
        save: ["read:README.md"],
      },
      "ses_1",
    );
    await waitFor(logged);
    assert.equal(services.pendingPermissionCardsByToken.size, 1);
  } finally {
    resetConfig({} as any);
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("el aviso de autoaprobación se activa con GUARDIAN_NOTIFY_ON_AUTO_APPROVE", async () => {
  resetConfig({ GUARDIAN_NOTIFY_ON_AUTO_APPROVE: "true" } as any);
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-perm-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const { services, audits, autoCardSent } = makeAutoApproveServices(workspace, sent);
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_auto",
        sessionID: "ses_1",
        action: "read",
        resources: ["README.md"],
        save: ["read:README.md"],
      },
      "ses_1",
    );
    await waitFor(autoCardSent);

    assert.ok(sent.some((item) => /Permiso autoaprobado/i.test(item.text)));
    assert.ok(audits.some((entry) => entry.kind === "auto-approved"));
  } finally {
    resetConfig({} as any);
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});
