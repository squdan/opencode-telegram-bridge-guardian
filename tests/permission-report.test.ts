/*
 * Pruebas del informe JSON de solicitudes de permiso.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createPermissionReport } from "../plugins/telegram-bridge-guardian/opencode/services/permission-report.service.ts";
import { resetConfig } from "../plugins/telegram-bridge-guardian/shared/config.ts";
import { DEFAULT_AUTO_APPROVAL_POLICY } from "../plugins/telegram-bridge-guardian/opencode/policy/auto-approval-policy.ts";
import { setLocale } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";

setLocale("es", true);

function makeServices(): any {
  return {
    workspaceRoot: "/workspace/proyecto",
    projectName: "proyecto",
    currentGitBranch: "main",
    safeRoots: ["/workspace/proyecto", "/tmp/opencode"],
    toolchainRoots: ["/tmp/opencode/node/bin"],
    versionLabel: () => "1.0.0",
    pluginVersionLabel: () => "2.5.0",
    logger: {
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    },
    autoApproval: {
      isEnabled: () => true,
      modelLabel: () => "modelo-llm",
      policySnapshot: () => ({
        ...DEFAULT_AUTO_APPROVAL_POLICY,
        categories: ["read", "edit", "delete", "tests", "runtime", "bash", "network", "install"],
        allowMediumRisk: true,
        allowHighRisk: true,
        allowInlineExecution: true,
        preset: "wide",
        enabledAt: 1,
      }),
    },
  };
}

function makeDetail(overrides: Record<string, unknown> = {}): any {
  return {
    requestID: "req_1",
    baseSummary: "[bash] npm test",
    analysisSummary: "[bash] npm test",
    summary: "Ejecutar tests",
    recommendation: {
      decision: "once",
      risk: "medio",
      reason: "tests del proyecto",
      code: "tests",
      params: { detail: "tests del proyecto" },
      signals: ["tests"],
    },
    capabilities: ["fs.read", "runtime", "tests"],
    reasonCodes: ["tests"],
    action: "bash",
    command: "npm test --password hunter2 && echo ok",
    commandHash: "abcdef1234567890",
    intent: "Ejecutar tests",
    cwd: "/workspace/proyecto",
    integrity: { hasCommand: true, truncated: false, analysisSafe: true },
    autoStatus: "evaluating",
    llmStatus: "pending",
    selection: {
      platform: "linux",
      platformScore: 1,
      dialect: "posix",
      dialectScore: 0.55,
      candidates: [{ id: "posix", score: 0.55, reason: "compatibilidad 55%" }],
      ambiguous: false,
      coverage: 1,
      reason: "compatibilidad 55%",
    },
    ...overrides,
  };
}

test("el informe guarda análisis local, LLM, decisión, rutas y política", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-report-"));
  resetConfig({ GUARDIAN_PERMISSION_REPORT_DIR: directory } as any);
  try {
    const report = createPermissionReport(makeServices());
    const detail = makeDetail();
    report.recordRequest("ses_1", detail, {
      workspaceRoot: "/workspace/proyecto",
      safeRoots: ["/workspace/proyecto", "/tmp/opencode"],
      toolchainRoots: ["/tmp/opencode/node/bin"],
    });
    report.recordEvaluation(
      "ses_1",
      {
        ...detail,
        llmStatus: "ok",
        llmDecision: "approve",
        llmConfidence: 0.72,
        llmReason: "tests rutinarios",
        llmCapabilities: ["proc.exec", "unknown", "fs.read"],
        llmModel: "modelo-llm",
      },
      "Arregla los tests fallidos",
    );
    detail.autoStatus = "approved";
    detail.autoReason = "";
    report.recordDecision(
      "ses_1",
      "req_1",
      "manual-approved",
      "decisión manual: once",
      detail,
    );

    const result = report.flushRun({
      rootSessionID: "ses_1",
      sessionIDs: ["ses_1"],
      outcome: "succeeded",
      project: "proyecto",
      branch: "main",
      model: "modelo-llm",
      agent: "Build",
      title: "Tests",
      startedAt: 1,
      completedAt: 2,
    });
    assert.equal(result.ok, true);
    if (!result.ok || result.empty) return assert.fail("el informe no se generó");

    assert.ok(fs.existsSync(result.path));
    const raw = fs.readFileSync(result.path, "utf8");
    assert.doesNotMatch(raw, /hunter2/);
    assert.match(raw, /\[REDACTED\]/);
    const parsed = JSON.parse(raw);
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.pluginVersion, "2.5.0");
    assert.match(parsed.pluginFingerprint, /^(?:sha256:[a-f0-9]{16}|unknown)$/);
    assert.deepEqual(parsed.unknownSummary, { entries: 0, byReasonCode: {} });
    assert.equal(parsed.runtimeVersion, "1.0.0");
    assert.equal(parsed.autoApproval.preset, "wide");
    assert.equal(parsed.autoApproval.policy.allowHighRisk, true);
    assert.equal(parsed.autoApproval.unknownMinConfidence, 0.85);
    assert.deepEqual(parsed.environment.safePaths, ["/workspace/proyecto", "/tmp/opencode"]);
    assert.deepEqual(parsed.environment.toolchainPaths, ["/tmp/opencode/node/bin"]);
    assert.equal(parsed.counts.total, 1);
    assert.equal(parsed.counts.manualApproved, 1);
    assert.equal(parsed.entries[0].sessionID, "ses_1");
    assert.equal(parsed.entries[0].requestID, "req_1");
    assert.equal(parsed.entries[0].local.risk, "medio");
    assert.equal(parsed.entries[0].local.reasonCode, "tests");
    assert.deepEqual(parsed.entries[0].local.reasonCodes, ["tests"]);
    assert.equal(parsed.entries[0].cwdEffective, "/workspace/proyecto");
    assert.equal(parsed.entries[0].cwdSource, "event");
    assert.deepEqual(parsed.entries[0].local.capabilities, ["fs.read", "runtime", "tests"]);
    assert.equal(parsed.entries[0].local.selection.dialect, "posix");
    assert.equal(parsed.entries[0].local.selection.coverage, 1);
    assert.equal(parsed.entries[0].autoApproval.unknownMinConfidence, 0.85);
    assert.equal(parsed.entries[0].autoApproval.status, "approved");
    assert.equal(parsed.entries[0].llm.decision, "approve");
    assert.equal(parsed.entries[0].llm.confidence, 0.72);
    assert.deepEqual(parsed.entries[0].llm.ignoredCapabilities.sort(), ["proc.exec", "unknown"]);
    assert.equal(parsed.entries[0].outcome, "manual-approved");
    assert.equal(parsed.entries[0].outcomeReason, "decisión manual: once");
    assert.equal(parsed.entries[0].userRequest, "Arregla los tests fallidos");
    assert.ok(parsed.entries[0].reviewHints.includes("llmConfidenceBelowThreshold"));
    assert.ok(parsed.entries[0].reviewHints.includes("manualOutcome"));
    assert.equal(fs.statSync(result.path).mode & 0o777, 0o600);

    const second = report.flushRun({
      rootSessionID: "ses_1",
      sessionIDs: ["ses_1"],
      outcome: "succeeded",
    });
    assert.equal(second.ok, true);
    if (second.ok) {
      assert.equal(second.status, "skipped");
      assert.equal(second.empty, true);
    }
  } finally {
    resetConfig({} as any);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("el informe clasifica en estricto las adiciones del LLM cuando hay unknown", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-report-unknown-"));
  resetConfig({ GUARDIAN_PERMISSION_REPORT_DIR: directory } as any);
  try {
    const report = createPermissionReport(makeServices());
    const detail = makeDetail({
      capabilities: ["unknown", "fs.read"],
      recommendation: {
        decision: "once",
        risk: "medio",
        reason: "ruta dinámica",
        code: "path.dynamic",
        params: { detail: "ruta dinámica" },
        signals: ["ruta dinámica"],
      },
    });
    report.recordRequest("ses_1", detail, {
      workspaceRoot: "/workspace/proyecto",
      safeRoots: ["/workspace/proyecto"],
      toolchainRoots: [],
    });
    report.recordEvaluation(
      "ses_1",
      {
        ...detail,
        llmStatus: "ok",
        llmDecision: "approve",
        llmConfidence: 0.9,
        llmCapabilities: ["env.path"],
        llmModel: "modelo-llm",
      },
      "consulta",
    );
    const result = report.flushRun({
      rootSessionID: "ses_1",
      sessionIDs: ["ses_1"],
      outcome: "succeeded",
    });
    assert.equal(result.ok, true);
    if (!result.ok || result.empty) return assert.fail("el informe no se generó");
    const parsed = JSON.parse(fs.readFileSync(result.path, "utf8"));
    assert.deepEqual(parsed.entries[0].llm.addedCapabilities, ["env.path"]);
    assert.deepEqual(parsed.entries[0].llm.ignoredCapabilities, []);
    assert.ok(parsed.entries[0].reviewHints.includes("unknownDetected"));
    assert.deepEqual(parsed.unknownSummary, {
      entries: 1,
      byReasonCode: { "path.dynamic": 1 },
    });
  } finally {
    resetConfig({} as any);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("el informe registra el cwd efectivo cuando el evento no lo aporta", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-report-cwd-"));
  resetConfig({ GUARDIAN_PERMISSION_REPORT_DIR: directory } as any);
  try {
    const report = createPermissionReport(makeServices());
    const detail = makeDetail({ cwd: undefined });
    report.recordRequest("ses_1", detail, {
      workspaceRoot: "/workspace/proyecto",
      safeRoots: ["/workspace/proyecto"],
      toolchainRoots: [],
    });
    const result = report.flushRun({
      rootSessionID: "ses_1",
      sessionIDs: ["ses_1"],
      outcome: "succeeded",
    });
    assert.equal(result.ok, true);
    if (!result.ok || result.empty) return assert.fail("el informe no se generó");
    const entry = JSON.parse(fs.readFileSync(result.path, "utf8")).entries[0];
    assert.equal(entry.cwd, undefined);
    assert.equal(entry.cwdEffective, "/workspace/proyecto");
    assert.equal(entry.cwdSource, "workspace-fallback");
  } finally {
    resetConfig({} as any);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("sin la variable activa no se escribe ningún informe", () => {
  resetConfig({} as any);
  const report = createPermissionReport(makeServices());
  report.recordRequest("ses_1", makeDetail(), {
    workspaceRoot: "/workspace/proyecto",
    safeRoots: [],
    toolchainRoots: [],
  });
  const result = report.flushRun({
    rootSessionID: "ses_1",
    sessionIDs: ["ses_1"],
    outcome: "succeeded",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.status, "disabled");
});

test("un run sin permisos no genera ningún informe vacío", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-report-empty-"));
  resetConfig({ GUARDIAN_PERMISSION_REPORT_DIR: directory } as any);
  try {
    const report = createPermissionReport(makeServices());
    const result = report.flushRun({
      rootSessionID: "ses_1",
      sessionIDs: ["ses_1"],
      outcome: "succeeded",
    });
    assert.equal(result.ok, true);
    if (!result.ok || result.status !== "skipped") return assert.fail("se escribió un informe vacío");
    assert.equal(result.empty, true);
    assert.equal(result.total, 0);
    assert.equal(result.path, "");
    assert.deepEqual(fs.readdirSync(directory), []);
  } finally {
    resetConfig({} as any);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("un fallo de escritura se devuelve como error, no como informe vacío", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-report-error-"));
  const notADirectory = path.join(base, "not-a-directory");
  fs.writeFileSync(notADirectory, "x");
  resetConfig({ GUARDIAN_PERMISSION_REPORT_DIR: notADirectory } as any);
  try {
    const report = createPermissionReport(makeServices());
    report.recordRequest("ses_1", makeDetail(), {
      workspaceRoot: "/workspace/proyecto",
      safeRoots: [],
      toolchainRoots: [],
    });
    const result = report.flushRun({
      rootSessionID: "ses_1",
      sessionIDs: ["ses_1"],
      outcome: "succeeded",
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, "error");
  } finally {
    resetConfig({} as any);
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("directory resuelve rutas relativas contra el workspace y oculta el desactivado", () => {
  resetConfig({ GUARDIAN_PERMISSION_REPORT_DIR: "reports" } as any);
  const report = createPermissionReport(makeServices());
  assert.equal(report.directory(), path.resolve("/workspace/proyecto", "reports"));
  resetConfig({} as any);
  assert.equal(report.directory(), "");
});

test("una solicitud ya resuelta no se contabiliza como pendiente", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-report-settled-"));
  resetConfig({ GUARDIAN_PERMISSION_REPORT_DIR: directory } as any);
  try {
    const report = createPermissionReport(makeServices());
    report.recordRequest("ses_1", makeDetail(), {
      workspaceRoot: "/workspace/proyecto",
      safeRoots: [],
      toolchainRoots: [],
    });
    report.recordSettled("ses_1", "req_1", "resuelta fuera de Telegram");
    const result = report.flushRun({
      rootSessionID: "ses_1",
      sessionIDs: ["ses_1"],
      outcome: "succeeded",
    });
    assert.equal(result.ok, true);
    if (!result.ok || result.status !== "written") return assert.fail("no se escribió el informe");
    assert.equal(result.counts.total, 1);
    assert.equal(result.counts.pending, 0);
    assert.equal(result.counts.alreadySettled, 1);
  } finally {
    resetConfig({} as any);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("una ruta UNC inválida desactiva el informe en vez de escribir en el workspace", () => {
  resetConfig({ GUARDIAN_PERMISSION_REPORT_DIR: String.raw`\\servidor\reports` } as any);
  try {
    const report = createPermissionReport(makeServices());
    assert.equal(report.directory(), "");
    report.recordRequest("ses_1", makeDetail(), {
      workspaceRoot: "/workspace/proyecto",
      safeRoots: [],
      toolchainRoots: [],
    });
    const result = report.flushRun({
      rootSessionID: "ses_1",
      sessionIDs: ["ses_1"],
      outcome: "succeeded",
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, "error");
  } finally {
    resetConfig({} as any);
  }
});

test("el aviso de confianza usa el umbral reforzado de unknown", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-report-unknown-"));
  resetConfig({
    GUARDIAN_PERMISSION_REPORT_DIR: directory,
    GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT: "90",
  } as any);
  try {
    const report = createPermissionReport(makeServices());
    const detail = makeDetail({
      capabilities: ["unknown", "fs.read"],
      autoStatus: "approved",
    });
    report.recordRequest("ses_1", detail, {
      workspaceRoot: "/workspace/proyecto",
      safeRoots: [],
      toolchainRoots: [],
    });
    report.recordEvaluation("ses_1", {
      ...detail,
      llmStatus: "ok",
      llmDecision: "approve",
      llmConfidence: 0.87,
      llmReason: "tests rutinarios",
      llmCapabilities: [],
    });
    report.recordDecision("ses_1", "req_1", "auto-approved", "excepción unknown");
    const result = report.flushRun({
      rootSessionID: "ses_1",
      sessionIDs: ["ses_1"],
      outcome: "succeeded",
    });
    assert.equal(result.ok, true);
    if (!result.ok || result.status !== "written") return assert.fail("no se escribió el informe");
    const entry = JSON.parse(fs.readFileSync(result.path, "utf8")).entries[0];
    assert.ok(entry.reviewHints.includes("llmConfidenceBelowThreshold"));
  } finally {
    resetConfig({} as any);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("el informe de parada agrupa las sesiones pendientes", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-report-"));
  resetConfig({ GUARDIAN_PERMISSION_REPORT_DIR: directory } as any);
  try {
    const report = createPermissionReport(makeServices());
    report.recordRequest("ses_1", makeDetail({ requestID: "req_1" }), {
      workspaceRoot: "/workspace/proyecto",
      safeRoots: [],
      toolchainRoots: [],
    });
    report.recordRequest("ses_2", makeDetail({ requestID: "req_2" }), {
      workspaceRoot: "/workspace/proyecto",
      safeRoots: [],
      toolchainRoots: [],
    });
    const result = report.flushAll("plugin-stop");
    assert.equal(result.ok, true);
    if (!result.ok || result.empty) return assert.fail("el informe de parada no se generó");
    const parsed = JSON.parse(fs.readFileSync(result.path, "utf8"));
    assert.equal(parsed.counts.total, 2);
    assert.equal(parsed.session.outcome, "plugin-stop");
    assert.equal(parsed.entries.length, 2);
  } finally {
    resetConfig({} as any);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("el informe marca la excepción de unknown y las capacidades sensibles aceptadas", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-report-hints-"));
  resetConfig({ GUARDIAN_PERMISSION_REPORT_DIR: directory } as any);
  try {
    const report = createPermissionReport(makeServices());
    const detail = makeDetail({ capabilities: ["unknown", "fs.read"] });
    report.recordRequest("ses_1", detail, {
      workspaceRoot: "/workspace/proyecto",
      safeRoots: ["/workspace/proyecto"],
      toolchainRoots: [],
    });
    report.recordEvaluation(
      "ses_1",
      {
        ...detail,
        llmStatus: "ok",
        llmDecision: "approve",
        llmConfidence: 0.95,
        llmReason: "lectura simple",
        llmCapabilities: [],
        llmModel: "modelo-llm",
      },
      "Revisa los tests",
    );
    report.recordDecision("ses_1", "req_1", "auto-approved", "excepción unknown");

    const result = report.flushRun({
      rootSessionID: "ses_1",
      sessionIDs: ["ses_1"],
      outcome: "succeeded",
    });
    assert.equal(result.ok, true);
    if (!result.ok || result.empty) return assert.fail("el informe no se generó");
    const entry = JSON.parse(fs.readFileSync(result.path, "utf8")).entries[0];
    assert.ok(entry.reviewHints.includes("wideUnknownAutoApproval"));
    assert.ok(!entry.reviewHints.includes("dangerousPermissionAccepted"));
  } finally {
    resetConfig({} as any);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("el informe alerta de una capacidad peligrosa aceptada", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-report-danger-"));
  resetConfig({ GUARDIAN_PERMISSION_REPORT_DIR: directory } as any);
  try {
    const report = createPermissionReport(makeServices());
    const detail = makeDetail({ capabilities: ["secrets.read"] });
    report.recordRequest("ses_1", detail, {
      workspaceRoot: "/workspace/proyecto",
      safeRoots: ["/workspace/proyecto"],
      toolchainRoots: [],
    });
    report.recordEvaluation(
      "ses_1",
      {
        ...detail,
        llmStatus: "ok",
        llmDecision: "approve",
        llmConfidence: 0.95,
        llmReason: "revisado",
        llmCapabilities: [],
        llmModel: "modelo-llm",
      },
      "Revisa el entorno",
    );
    report.recordDecision("ses_1", "req_1", "manual-approved", "decisión manual");

    const result = report.flushRun({
      rootSessionID: "ses_1",
      sessionIDs: ["ses_1"],
      outcome: "succeeded",
    });
    assert.equal(result.ok, true);
    if (!result.ok || result.empty) return assert.fail("el informe no se generó");
    const entry = JSON.parse(fs.readFileSync(result.path, "utf8")).entries[0];
    assert.ok(entry.reviewHints.includes("dangerousPermissionAccepted"));
  } finally {
    resetConfig({} as any);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
