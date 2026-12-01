/*
 * Pruebas de la política de autoaprobación y sus límites.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_AUTO_APPROVAL_POLICY,
  DEFAULT_WIDE_UNKNOWN_MIN_CONFIDENCE,
  WIDE_ACTIVATION_CATEGORIES,
  capabilitiesForCategories,
  capabilityCategory,
  classifyLlmCapabilities,
  describeAutoApprovalPolicy,
  evaluateAutoApproval,
  normalizeAssessmentCapability,
  parseAutoApprovalCategories,
  precheckAutoApproval,
  presetForCategories,
  wideUnknownMinConfidence,
  type AutoApprovalPolicy,
} from "../plugins/telegram-bridge-guardian/opencode/policy/auto-approval-policy.ts";
import type { PermissionRecommendation } from "../plugins/telegram-bridge-guardian/opencode/policy/permission-risk.ts";
import type { SafetyAssessment } from "../plugins/telegram-bridge-guardian/integrations/opencode-go/auto-approval-prompt.ts";
import { setLocale } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";
import { resetConfig } from "../plugins/telegram-bridge-guardian/shared/config.ts";

setLocale("es", true);

const ALWAYS_LOW: PermissionRecommendation = {
  decision: "always",
  risk: "bajo",
  reason: "lectura",
  signals: ["lectura"],
};

function policy(overrides: Partial<AutoApprovalPolicy> = {}): AutoApprovalPolicy {
  return { ...DEFAULT_AUTO_APPROVAL_POLICY, enabledAt: Date.now(), categories: ["read"], ...overrides };
}

function assessment(overrides: Partial<SafetyAssessment> = {}): SafetyAssessment {
  return {
    decision: "approve",
    confidence: 0.99,
    capabilities: [],
    commandHash: "hash",
    reason: "ok",
    ...overrides,
  };
}

const integrity = { hasCommand: true, truncated: false, analysisSafe: true };

const ONCE_MEDIUM: PermissionRecommendation = {
  decision: "once",
  risk: "medio",
  reason: "tests del proyecto",
  signals: ["tests"],
};

function mediumPolicy(): AutoApprovalPolicy {
  return policy({
    categories: ["read", "edit", "tests", "install", "runtime"],
    allowMediumRisk: true,
  });
}

function widePolicy(): AutoApprovalPolicy {
  return policy({
    categories: [...WIDE_ACTIVATION_CATEGORIES],
    allowMediumRisk: true,
    allowHighRisk: true,
    allowInlineExecution: true,
    preset: "wide",
  });
}

test("la confianza mínima por defecto permite aprobaciones habituales del LLM", () => {
  assert.equal(DEFAULT_AUTO_APPROVAL_POLICY.minLlmConfidence, 0.8);
  assert.equal(DEFAULT_WIDE_UNKNOWN_MIN_CONFIDENCE, 0.85);
  assert.equal(wideUnknownMinConfidence(), 0.85);
});

test("el ruido estructural del LLM no bloquea una aprobación local válida", () => {
  const result = evaluateAutoApproval({
    recommendation: ONCE_MEDIUM,
    capabilities: ["fs.read", "tests"],
    integrity,
    policy: mediumPolicy(),
    assessment: assessment({
      confidence: 0.82,
      capabilities: [
        "proc.exec",
        "unknown",
        "outside.workspace",
        "env.read",
        "env.path",
        "runtime",
        "fs.read",
      ],
    }),
    commandHash: "hash",
    now: Date.now(),
  });
  assert.equal(result.decision, "approve");
});

test("el LLM sigue añadiendo riesgos concretos que bloquean", () => {
  for (const capability of ["net.outbound", "secrets.read", "fs.delete", "pkg.publish"]) {
    const result = evaluateAutoApproval({
      recommendation: ONCE_MEDIUM,
      capabilities: ["fs.read", "tests"],
      integrity,
      policy: mediumPolicy(),
      assessment: assessment({ capabilities: [capability] }),
      commandHash: "hash",
      now: Date.now(),
    });
    assert.equal(result.decision, "manual", capability);
  }
});

test("parsea categorías y alias, y rechaza desconocidas", () => {
  const parsed = parseAutoApprovalCategories("read,edicion bash todo");
  assert.equal(parsed.all, true);
  assert.ok(parsed.categories.includes("read"));
  assert.ok(parsed.categories.includes("edit"));
  assert.ok(parsed.categories.includes("bash"));
  assert.deepEqual(parsed.unknown, []);
  assert.deepEqual(parseAutoApprovalCategories("foo").unknown, ["foo"]);
});

test("describe la política activa sin caducidad temporal", () => {
  assert.match(describeAutoApprovalPolicy(policy()), /activada/);
  assert.match(
    describeAutoApprovalPolicy(policy({ enabledAt: Date.now() - 48 * 60 * 60 * 1000 })),
    /activada/,
  );
  assert.doesNotMatch(
    describeAutoApprovalPolicy(policy({ enabledAt: Date.now() - 48 * 60 * 60 * 1000 })),
    /caducada|caduca/i,
  );
});

test("mapea capacidades a categorías y degrada nombres desconocidos", () => {
  assert.equal(capabilityCategory("fs.read"), "read");
  assert.equal(capabilityCategory("proc.exec"), "bash");
  assert.equal(capabilityCategory("pkg.install"), "install");
  assert.equal(capabilityCategory("unknown"), null);
  assert.equal(normalizeAssessmentCapability("lectura"), "unknown");
  assert.equal(normalizeAssessmentCapability("fs.read"), "fs.read");
});

test("una política antigua sigue activa; sin activar, truncada o sin capacidades es manual", () => {
  assert.equal(
    precheckAutoApproval({
      recommendation: ALWAYS_LOW,
      capabilities: ["fs.read"],
      integrity,
      policy: policy({ enabledAt: Date.now() - 48 * 60 * 60 * 1000 }),
      now: Date.now(),
    }).decision,
    "approve",
  );
  assert.equal(
    precheckAutoApproval({
      recommendation: ALWAYS_LOW,
      capabilities: ["fs.read"],
      integrity,
      policy: policy({ enabledAt: 0 }),
      now: Date.now(),
    }).decision,
    "manual",
  );
  assert.equal(
    precheckAutoApproval({
      recommendation: ALWAYS_LOW,
      capabilities: ["fs.read"],
      integrity: { ...integrity, truncated: true },
      policy: policy(),
      now: Date.now(),
    }).decision,
    "manual",
  );
  assert.equal(
    precheckAutoApproval({
      recommendation: ALWAYS_LOW,
      capabilities: [],
      integrity,
      policy: policy(),
      now: Date.now(),
    }).decision,
    "manual",
  );
});

test("confianza baja, hash distinto y capacidades extra pasan a manual", () => {
  assert.equal(
    evaluateAutoApproval({
      recommendation: ALWAYS_LOW,
      capabilities: ["fs.read"],
      integrity,
      policy: policy(),
      assessment: assessment({ confidence: 0.5 }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "manual",
  );
  assert.equal(
    evaluateAutoApproval({
      recommendation: ALWAYS_LOW,
      capabilities: ["fs.read"],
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
      recommendation: ALWAYS_LOW,
      capabilities: ["fs.read"],
      integrity,
      policy: policy(),
      assessment: assessment({ capabilities: ["net.outbound"] }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "manual",
  );
});

test("el LLM no puede aprobar una denegación determinista", () => {
  assert.equal(
    evaluateAutoApproval({
      recommendation: { ...ALWAYS_LOW, decision: "deny", risk: "crítico" },
      capabilities: ["fs.read"],
      integrity,
      policy: policy(),
      assessment: assessment(),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "manual",
  );
});


test("las categorías y las capacidades usan el mismo vocabulario", () => {
  assert.deepEqual(capabilitiesForCategories(["read", "tests"]), ["fs.read", "tests"]);
  const medium = capabilitiesForCategories(["read", "edit", "tests", "install", "runtime"]);
  assert.deepEqual(medium, [
    "fs.read",
    "fs.write",
    "fs.meta",
    "tests",
    "pkg.install",
    "runtime",
  ]);
  assert.deepEqual(capabilitiesForCategories(["config"]), [
    "git.write",
    "system.config",
    "env.read",
    "env.write",
  ]);
});

test("el perfil amplio permite borrado y código inline si el LLM los aprueba", () => {
  const deleteHigh: PermissionRecommendation = {
    decision: "once",
    risk: "alto",
    reason: "borrado acotado",
    signals: ["fs.delete"],
  };
  assert.equal(
    evaluateAutoApproval({
      recommendation: deleteHigh,
      capabilities: ["fs.delete", "fs.write"],
      integrity,
      policy: widePolicy(),
      assessment: assessment({ confidence: 0.9 }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "approve",
  );
  assert.equal(
    evaluateAutoApproval({
      recommendation: ONCE_MEDIUM,
      capabilities: ["proc.exec", "proc.inline"],
      integrity,
      policy: widePolicy(),
      assessment: assessment({ confidence: 0.9 }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "approve",
  );
});

test("el perfil amplio sigue bloqueando deny, secretos, rutas externas y capacidades desconocidas", () => {
  for (const capability of ["secrets.read", "outside.workspace", "pkg.publish", "proc.privileged"]) {
    assert.equal(
      evaluateAutoApproval({
        recommendation: ONCE_MEDIUM,
        capabilities: [capability as any],
        integrity,
        policy: widePolicy(),
        assessment: assessment({ confidence: 0.99 }),
        commandHash: "hash",
        now: Date.now(),
      }).decision,
      "manual",
      capability,
    );
  }
  assert.equal(
    evaluateAutoApproval({
      recommendation: { ...ONCE_MEDIUM, decision: "deny", risk: "crítico" },
      capabilities: ["fs.delete"],
      integrity,
      policy: widePolicy(),
      assessment: assessment({ confidence: 0.99 }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "manual",
  );
});

test("el perfil amplio puede autoaprobar unknown solo con confianza reforzada", () => {
  const unknown = evaluateAutoApproval({
    recommendation: ONCE_MEDIUM,
    capabilities: ["unknown", "fs.read"],
    integrity,
    policy: widePolicy(),
    assessment: assessment({ confidence: 0.95 }),
    commandHash: "hash",
    now: Date.now(),
  });
  assert.equal(unknown.decision, "approve");
  assert.deepEqual(unknown.deferredCapabilities, ["unknown"]);
  assert.match(unknown.reason, /excepción unknown/);

  assert.equal(
    evaluateAutoApproval({
      recommendation: ONCE_MEDIUM,
      capabilities: ["unknown", "fs.read"],
      integrity,
      policy: widePolicy(),
      assessment: assessment({ confidence: 0.84 }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "manual",
  );
  assert.equal(
    evaluateAutoApproval({
      recommendation: ONCE_MEDIUM,
      capabilities: ["unknown", "fs.read"],
      integrity,
      policy: widePolicy(),
      assessment: assessment({ confidence: 0.85 }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "approve",
  );

  for (const strictCapability of [
    "secrets.read",
    "outside.workspace",
    "proc.privileged",
    "net.outbound",
    "fs.write",
    "proc.inline",
  ]) {
    assert.equal(
      evaluateAutoApproval({
        recommendation: ONCE_MEDIUM,
        capabilities: ["unknown", "fs.read"],
        integrity,
        policy: widePolicy(),
        assessment: assessment({ confidence: 0.99, capabilities: [strictCapability] }),
        commandHash: "hash",
        now: Date.now(),
      }).decision,
      "manual",
      strictCapability,
    );
  }

  assert.equal(
    evaluateAutoApproval({
      recommendation: ONCE_MEDIUM,
      capabilities: ["unknown", "fs.read"],
      integrity,
      policy: widePolicy(),
      assessment: assessment({ confidence: 0.99, capabilities: ["runtime"] }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "approve",
  );

  assert.equal(
    evaluateAutoApproval({
      recommendation: ONCE_MEDIUM,
      capabilities: ["unknown", "fs.read"],
      integrity,
      policy: widePolicy(),
      assessment: assessment({ confidence: 0.99, capabilities: ["env.path"] }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "approve",
  );

  assert.equal(
    evaluateAutoApproval({
      recommendation: ONCE_MEDIUM,
      capabilities: ["unknown", "fs.read"],
      integrity,
      policy: mediumPolicy(),
      assessment: assessment({ confidence: 0.99 }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "manual",
  );
});

test("el umbral de unknown se puede configurar por entorno", (t) => {
  t.after(() => resetConfig({}));
  resetConfig({ GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT: "90" });
  assert.equal(wideUnknownMinConfidence(), 0.9);
  assert.equal(
    evaluateAutoApproval({
      recommendation: ONCE_MEDIUM,
      capabilities: ["unknown", "fs.read"],
      integrity,
      policy: widePolicy(),
      assessment: assessment({ confidence: 0.89 }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "manual",
  );
  assert.equal(
    evaluateAutoApproval({
      recommendation: ONCE_MEDIUM,
      capabilities: ["unknown", "fs.read"],
      integrity,
      policy: widePolicy(),
      assessment: assessment({ confidence: 0.9 }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "approve",
  );

  resetConfig({ GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT: "80" });
  assert.equal(wideUnknownMinConfidence(), 0.8);
  assert.equal(
    evaluateAutoApproval({
      recommendation: ONCE_MEDIUM,
      capabilities: ["unknown", "fs.read"],
      integrity,
      policy: widePolicy(),
      assessment: assessment({ confidence: 0.8 }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "approve",
  );
});

test("el umbral configurado nunca baja de minLlmConfidence", (t) => {
  t.after(() => resetConfig({}));
  resetConfig({ GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT: "80" });
  const strictPolicy = policy({
    ...widePolicy(),
    minLlmConfidence: 0.9,
  });
  assert.equal(
    evaluateAutoApproval({
      recommendation: ONCE_MEDIUM,
      capabilities: ["unknown", "fs.read"],
      integrity,
      policy: strictPolicy,
      assessment: assessment({ confidence: 0.85 }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "manual",
  );
});

test("el perfil amplio exige revisión LLM para riesgo alto y proc.exec sin runtime", () => {
  assert.equal(
    evaluateAutoApproval({
      recommendation: { ...ONCE_MEDIUM, risk: "alto" },
      capabilities: ["fs.delete"],
      integrity,
      policy: widePolicy(),
      assessment: assessment({ decision: "deny", reason: "borrado destructivo" }),
      commandHash: "hash",
      now: Date.now(),
    }).decision,
    "deny",
  );
  assert.equal(
    precheckAutoApproval({
      recommendation: { ...ONCE_MEDIUM, risk: "alto" },
      capabilities: ["net.outbound", "proc.exec"],
      integrity,
      policy: widePolicy(),
      now: Date.now(),
    }).decision,
    "manual",
  );
  assert.equal(
    precheckAutoApproval({
      recommendation: ONCE_MEDIUM,
      capabilities: ["proc.exec", "proc.inline"],
      integrity,
      policy: mediumPolicy(),
      now: Date.now(),
    }).decision,
    "manual",
  );
});

test("classifyLlmCapabilities separa ruido estructural y riesgos añadidos", () => {
  const result = classifyLlmCapabilities(
    ["fs.read", "runtime", "tests"],
    ["proc.exec", "unknown", "fs.delete", "net.outbound"],
    widePolicy(),
  );
  assert.deepEqual(result.ignored.sort(), ["proc.exec", "unknown"]);
  assert.deepEqual(result.added.sort(), ["fs.delete", "net.outbound"]);
  assert.equal(presetForCategories([...WIDE_ACTIVATION_CATEGORIES]), "wide");
});
