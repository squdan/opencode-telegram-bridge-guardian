/*
 * Pruebas de la capa de presentación: escape, truncado, acciones y tarjetas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { resetLocaleForTests } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";
import {
  capabilityLabels,
  escapeHtml,
  oneLine,
  riskIcon,
  riskTone,
  htmlToPlainText,
  truncateMiddle,
} from "../plugins/telegram-bridge-guardian/telegram/presentation/render.ts";
import {
  actionData,
  parseTelegramAction,
} from "../plugins/telegram-bridge-guardian/telegram/presentation/actions.ts";
import { buildModeKeyboard } from "../plugins/telegram-bridge-guardian/telegram/services/mode.service.ts";
import {
  buildAutoApprovedCard,
  buildPermissionCard,
  buildPermissionCommand,
  buildPermissionDecisionCard,
  buildPermissionDetails,
  buildPermissionLlmAnalysis,
  buildPermissionLocalAnalysis,
} from "../plugins/telegram-bridge-guardian/telegram/presentation/cards/permission.ts";
import {
  buildAutoApprovalDetail,
  buildAutoApprovalList,
} from "../plugins/telegram-bridge-guardian/telegram/presentation/cards/audit.ts";
import { buildRunCloseCard, buildRunTerminalCard } from "../plugins/telegram-bridge-guardian/telegram/presentation/cards/run.ts";
import { buildPermissionReportNotice } from "../plugins/telegram-bridge-guardian/telegram/presentation/cards/report.ts";
import { buildStatusCard, buildStatusDetails } from "../plugins/telegram-bridge-guardian/telegram/presentation/cards/status.ts";

resetLocaleForTests("es", true);

function detail(overrides: Record<string, unknown> = {}): any {
  return {
    requestID: "req_1",
    baseSummary: "[bash] npm run check",
    analysisSummary: "[bash] npm run check",
    summary: "resumen",
    recommendation: {
      decision: "once",
      risk: "medio",
      reason: "ejecuta tests del proyecto",
      signals: ["tests"],
    },
    capabilities: ["tests", "proc.exec", "fs.read"],
    action: "bash",
    command: "npm run check",
    commandHash: "abc123",
    intent: "Ejecutar los tests del proyecto",
    cwd: "/tmp/opencode/proyecto",
    integrity: { hasCommand: true, truncated: false, analysisSafe: true },
    autoStatus: "none",
    llmStatus: "none",
    ...overrides,
  };
}

function pending(overrides: Record<string, unknown> = {}): any {
  return {
    token: "abcdef0123456789",
    sessionID: "ses_1",
    requestIDs: ["req_1"],
    details: [detail()],
    summary: "resumen",
    createdAt: Date.now() - 120000,
    sourceMessageID: "msg_1",
    action: "bash",
    groupKey: "g",
    flushTimer: null,
    resolving: false,
    sent: true,
    sending: false,
    sendAttempts: 1,
    alwaysSafe: true,
    uncertain: false,
    autoEvaluations: 0,
    ...overrides,
  };
}

const context = {
  project: "proyecto",
  branch: "main",
  model: "deepseek",
  agent: "build",
};

test("escapeHtml neutraliza etiquetas y atributos", () => {
  assert.equal(escapeHtml("<b>&</b>"), "&lt;b&gt;&amp;&lt;/b&gt;");
  assert.equal(htmlToPlainText("<b>hola</b><br>mundo"), "hola\nmundo");
});

test("truncateMiddle conserva cabeza y cola de un comando", () => {
  const value = `rm -rf ${"x".repeat(100)} | sh`;
  const out = truncateMiddle(value, 40);
  assert.ok(out.startsWith("rm -rf"));
  assert.ok(out.endsWith("| sh"));
  assert.ok(out.length <= 40);
});

test("oneLine colapsa espacios y saltos", () => {
  assert.equal(oneLine("a\n\n b\tc", 50), "a b c");
});

test("las capacidades se muestran en lenguaje humano y sin duplicados", () => {
  assert.deepEqual(capabilityLabels(["fs.read", "fs.read", "proc.exec", "outside.workspace"]), [
    "leer archivos",
    "ejecutar procesos",
    "fuera del workspace",
  ]);
  assert.equal(riskTone("crítico"), "critical");
  assert.equal(riskIcon("critical"), "🟣");
});

test("callback_data respeta el límite y parsea a acciones tipadas", () => {
  assert.equal(actionData.permission("abcdef0123456789", "once"), "perm:abcdef0123456789:once");
  assert.deepEqual(parseTelegramAction("perm:abcdef0123456789:reject"), {
    kind: "permission",
    token: "abcdef0123456789",
    decision: "reject",
  });
  assert.deepEqual(parseTelegramAction("dash:pending"), {
    kind: "dashboard",
    command: "pending",
  });
  assert.deepEqual(parseTelegramAction("permdetail:abcdef0123456789"), {
    kind: "permission-details",
    token: "abcdef0123456789",
  });
  assert.deepEqual(parseTelegramAction("permcmd:abcdef0123456789:2"), {
    kind: "permission-command",
    token: "abcdef0123456789",
    index: 2,
  });
  assert.deepEqual(parseTelegramAction("permlocal:abcdef0123456789:1"), {
    kind: "permission-local",
    token: "abcdef0123456789",
    index: 1,
  });
  assert.deepEqual(parseTelegramAction("langconn:en"), {
    kind: "language-connection",
    locale: "en",
  });
  assert.deepEqual(parseTelegramAction("lang:es"), {
    kind: "language",
    locale: "es",
  });
  assert.deepEqual(parseTelegramAction("dash:auto:ses_1"), {
    kind: "dashboard",
    command: "auto",
    sessionID: "ses_1",
  });
  assert.equal(actionData.permissionCommand("f".repeat(16), 9).startsWith("permcmd:"), true);
  assert.ok(actionData.sessionInterrupt("ses_1").length > 0);
  assert.equal(parseTelegramAction("perm:zzz:once").kind, "unknown");
  assert.ok(Buffer.byteLength(actionData.permission("f".repeat(16), "always")) <= 64);
});

test("la tarjeta de permiso es compacta y el comando solo aparece bajo demanda", () => {
  const card = buildPermissionCard(pending(), context, {
    alwaysSafe: true,
    canAnalyze: true,
    interactive: true,
  });
  assert.ok(card.text.includes("Permiso"));
  assert.ok(card.text.includes("Riesgo"));
  assert.ok(card.text.includes("Recomendación"));
  assert.ok(!card.text.includes("npm run check"));
  assert.ok(!card.text.includes("ID Telegram"));
  assert.ok(card.text.length <= 4096);
  assert.equal(card.replyMarkup?.inline_keyboard[0]?.length, 3);

  const details = buildPermissionDetails(pending(), context, { canAnalyze: true });
  assert.ok(details.text.includes("ID Telegram"));
  assert.ok(details.text.includes("Solicitudes incluidas: 1"));
  assert.ok(!details.text.includes("npm run check"));
  assert.ok(details.text.includes("Hash del comando"));
  assert.ok(
    details.replyMarkup?.inline_keyboard.some((row) =>
      row.some((button) => button.callback_data.startsWith("permcmd:")),
    ),
  );
});

test("una tarjeta agrupada muestra todas las solicitudes", () => {
  const second = detail({ requestID: "req_2", action: "read", command: "", baseSummary: "[read] README.md" });
  const card = buildPermissionCard(pending({ requestIDs: ["req_1", "req_2"], details: [detail(), second] }), context, {
    alwaysSafe: false,
    canAnalyze: false,
    interactive: true,
  });
  assert.ok(card.text.includes("2 solicitudes"));
  assert.ok(card.text.includes("2/2"));
  assert.equal(card.replyMarkup?.inline_keyboard[0]?.length, 2);
});

test("la tarjeta de decisión conserva detalles, comando y análisis de la solicitud aprobada", () => {
  const id = "abcdef0123456789";
  const card = buildPermissionDecisionCard(
    pending(),
    "once",
    true,
    context,
    1200,
    [id],
    { canAnalyze: true },
  );
  assert.ok(card.text.includes("Permiso aprobado"));
  const buttons = (card.replyMarkup?.inline_keyboard || []).flat();
  assert.ok(buttons.some((button) => button.callback_data === `permdetail:${id}`));
  assert.ok(buttons.some((button) => button.callback_data === `permcmd:${id}:0`));
  assert.ok(buttons.some((button) => button.callback_data === `analyze:${id}`));

  const auto = buildAutoApprovedCard(pending(), context, {
    canAnalyze: true,
    recordID: id,
    detailID: id,
  });
  const autoButtons = (auto.replyMarkup?.inline_keyboard || []).flat();
  assert.ok(autoButtons.some((button) => button.callback_data === `permdetail:${id}`));
  assert.ok(autoButtons.some((button) => button.callback_data === `permcmd:${id}:0`));
  assert.ok(autoButtons.some((button) => button.callback_data === `analyze:${id}`));
});

test("el cierre incluye duración y botones útiles", () => {
  const card = buildRunCloseCard({
    context,
    sessionID: "ses_1",
    title: "Refactor",
    durationMs: 134000,
    incidents: false,
    unknownSubagents: false,
    subagents: { total: 2, succeeded: 2, failed: 0, interrupted: 0, unknown: 0 },
    usage: { inputTokens: 1234, outputTokens: 567, totalCost: 0.0123 },
    resultToken: "abcdef0123456789",
    decisions: { manualApproved: 2, autoApproved: 1, manualRejected: 0 },
  });
  assert.ok(card.text.includes("2 min"));
  assert.ok(card.text.includes("Subagentes: 2"));
  assert.ok(card.text.includes("2 manuales"));
  assert.ok(card.text.includes("1 automáticas"));
  assert.ok(card.replyMarkup?.inline_keyboard[0]?.some((b) => b.text.includes("Resultado")));
  assert.ok(
    card.replyMarkup?.inline_keyboard.some((row) =>
      row.some((button) => button.callback_data === "dash:auto:ses_1"),
    ),
  );
});

test("el cierre indica el informe generado, fallido o desactivado; omite los vacíos", () => {
  const base = {
    context,
    sessionID: "ses_1",
    durationMs: 1000,
    incidents: false,
    unknownSubagents: false,
    subagents: { total: 0, succeeded: 0, failed: 0, interrupted: 0, unknown: 0 },
  };
  const written = buildRunCloseCard({
    ...base,
    report: {
      status: "written",
      path: "/tmp/reports/permission-report.json",
      total: 3,
      counts: { autoApproved: 1, manualApproved: 2, manualRejected: 0, blocked: 0, denied: 0, failed: 0, alreadySettled: 0 },
    },
  });
  assert.match(written.text, /Informe de permisos: <code>\/tmp\/reports\/permission-report\.json<\/code> · 3 solicitudes/);

  const empty = buildRunCloseCard({
    ...base,
    report: {
      status: "written",
      path: "/tmp/reports/empty.json",
      total: 0,
      counts: { autoApproved: 0, manualApproved: 0, manualRejected: 0, blocked: 0, denied: 0, failed: 0, alreadySettled: 0 },
    },
  });
  assert.ok(!empty.text.includes("Informe de permisos"));

  const failed = buildRunCloseCard({
    ...base,
    report: { status: "error", error: "EACCES: permission denied <reports>" },
  });
  assert.match(failed.text, /no generado/);
  assert.ok(failed.text.includes("&lt;reports&gt;"));

  const disabled = buildRunCloseCard({ ...base, report: { status: "disabled" } });
  assert.ok(!disabled.text.includes("Informe de permisos"));

  const escaped = buildRunCloseCard({
    ...base,
    report: {
      status: "written",
      path: `/tmp/<x>&/report.json`,
      total: 1,
      counts: { autoApproved: 0, manualApproved: 1, manualRejected: 0, blocked: 0, denied: 0, failed: 0, alreadySettled: 0 },
    },
  });
  assert.ok(escaped.text.includes("&lt;x&gt;&amp;"));

  const terminal = buildRunTerminalCard({
    context,
    sessionID: "ses_1",
    kind: "error",
    report: { status: "written", path: "/tmp/reports/error.json", total: 0, counts: { autoApproved: 0, manualApproved: 0, manualRejected: 0, blocked: 0, denied: 0, failed: 0, alreadySettled: 0 } },
  });
  assert.ok(!terminal.text.includes("Informe de permisos"));
  assert.ok(terminal.text.includes("GUARDIAN_LOG_DIR"));
  assert.ok(terminal.text.includes("GUARDIAN_PERMISSION_REPORT_DIR"));
});

test("el panel de estado es compacto y ofrece acciones", () => {
  const card = buildStatusCard({
    sessionID: "ses_1",
    title: "Refactor",
    context,
    status: "waiting_permission",
    durationMs: 61000,
    lastActivityMs: 5000,
    pendingPermissions: 1,
    pendingForms: 0,
    subagents: 1,
    activeSubagents: 1,
    shells: 0,
    queued: 0,
    background: 0,
    tools: ["edit"],
    step: "edit src/app.ts",
  });
  assert.ok(card.text.includes("Esperando permiso"));
  assert.ok(card.text.includes("1 permiso"));
  assert.ok(card.text.includes("edit src/app.ts"));
  assert.ok(card.replyMarkup?.inline_keyboard[0]?.length === 3);
});

test("las sub-vistas muestran comando, análisis local y LLM bajo demanda", () => {
  const model = pending();
  const command = buildPermissionCommand(model, 0, context);
  assert.ok(command?.text.includes("npm run check"));
  assert.ok(command?.text.includes("Hash del comando"));
  assert.ok(command?.text.includes("Directorio") || command?.text.includes("cwd"));
  assert.ok(
    command?.replyMarkup?.inline_keyboard[0]?.some((button) =>
      button.callback_data.startsWith("permdetail:"),
    ),
  );

  const withAnalyze = buildPermissionCommand(model, 0, context, { canAnalyze: true });
  assert.ok(
    withAnalyze?.replyMarkup?.inline_keyboard.some((row) =>
      row.some((button) => button.callback_data.startsWith("analyze:")),
    ),
  );

  const local = buildPermissionLocalAnalysis(model, 0, context);
  assert.ok(local?.text.includes("Análisis local"));
  assert.ok(local?.text.includes("ejecuta tests del proyecto"));
  assert.ok(!local?.text.includes("npm run check"));

  const withLlm = pending({
    details: [
      detail({
        intent: "Ejecutar tests",
        llmStatus: "ok",
        llmDecision: "approve",
        llmConfidence: 0.94,
        llmReason: "solo ejecuta tests del proyecto",
        llmModel: "modelo-llm",
      }),
    ],
  });
  const llm = buildPermissionLlmAnalysis(withLlm, 0, context);
  assert.ok(llm?.text.includes("modelo-llm"));
  assert.ok(llm?.text.includes("94%"));
  assert.ok(llm?.text.includes("solo ejecuta tests del proyecto"));
});

test("la auditoría de autoaprobaciones lista y detalla sin filtrar el comando", () => {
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
      commandHash: "hash-123",
      risk: "medio",
      capabilities: ["tests"],
      localDecision: "once/medio",
      localReason: "tests del proyecto",
      llmDecision: "approve",
      llmConfidence: 0.94,
      llmReason: "solo tests",
      llmModel: "modelo-llm",
    },
  ];
  const list = buildAutoApprovalList("ses_1", entries, context);
  assert.ok(list.text.includes("Autoaprobaciones"));
  assert.ok(list.text.includes("Ejecutar los tests"));
  assert.ok(!list.text.includes("npm test"));
  assert.ok(
    list.replyMarkup?.inline_keyboard.flat().some((button) =>
      button.callback_data.startsWith("aad:"),
    ),
  );

  const detailCard = buildAutoApprovalDetail(entries[0], context);
  assert.ok(detailCard.text.includes("Autoaprobación"));
  assert.ok(detailCard.text.includes("solo tests"));
  assert.ok(detailCard.text.includes("npm test"));
});

test("el detalle de sesión usa secciones y acciones sin duplicar la cabecera", () => {
  const details = buildStatusDetails(
    {
      sessionID: "ses_1",
      title: "Refactor",
      context,
      status: "running",
      durationMs: 61000,
      lastActivityMs: 5000,
      pendingPermissions: 0,
      pendingForms: 0,
      subagents: 1,
      activeSubagents: 1,
      shells: 1,
      queued: 0,
      background: 0,
      tools: ["edit"],
      step: "edit src/app.ts",
      usage: { inputTokens: 1000, outputTokens: 200, totalCost: 0.01 },
      decisions: { manualApproved: 2, autoApproved: 1, manualRejected: 0 },
      updatedAt: Date.now(),
    },
    "",
    { canInterrupt: true },
  );
  assert.ok(details.text.includes("Detalles de la sesión"));
  assert.equal((details.text.match(/Detalles de la sesión/g) || []).length, 1);
  assert.ok(details.text.includes("Decisiones"));
  assert.ok(details.text.includes("2 manuales"));
  assert.ok(details.text.includes("1 automáticas"));
  assert.ok(
    details.replyMarkup?.inline_keyboard.flat().some((button) =>
      button.callback_data.startsWith("sessint:"),
    ),
  );
});

test("los botones de modo marcan el actual y permiten cambiar al otro", () => {
  const keyboard = buildModeKeyboard(
    { formatter: { displayAgent: (value: string) => value.toUpperCase() } } as any,
    "plan",
    [
      { id: "plan", name: "Plan" },
      { id: "build", name: "Build" },
    ],
  );
  const buttons = keyboard.inline_keyboard.flat();
  assert.deepEqual(
    buttons.map((button) => button.callback_data),
    ["mode:plan", "mode:build"],
  );
  assert.match(buttons[0]!.text, /✅/);
  assert.match(buttons[1]!.text, /BUILD/);
});

test("el aviso del informe incluye la ruta escapada y los contadores", () => {
  const notice = buildPermissionReportNotice({
    path: "/tmp/permiso<&>.json",
    total: 4,
    counts: {
      autoApproved: 2,
      manualApproved: 1,
      manualRejected: 0,
      blocked: 1,
      denied: 0,
      failed: 0,
      alreadySettled: 1,
    },
  });
  assert.match(notice.text, /Resumen de solicitudes de permisos/);
  assert.match(notice.text, /permiso&lt;&amp;&gt;\.json/);
  assert.match(notice.text, /autoaprobadas: 2/);
  assert.match(notice.text, /bloqueadas: 1/);
  assert.match(notice.text, /ya resueltas: 1/);
});