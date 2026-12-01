/*
 * Política de autoaprobación.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El LLM no autoriza por sí solo: la autoaprobación exige que una política
 * determinista y explícita permita el conjunto de capacidades detectadas. El
 * LLM solo puede añadir capacidades o vetar; nunca reducir el riesgo.
 */
import type { PermissionRecommendation } from "./permission-risk";
import { NEVER_AUTO_APPROVE, type Capability } from "./capabilities";
import {
  capabilitiesForCategories,
  categoryOf,
  llmAuthorityOf,
  type AutoApprovalCategory,
} from "./capability-registry";
import { isCapability } from "../../shared/capabilities";
import { CONFIG } from "../../shared/config";
import { capabilityLabels } from "../../shared/capability-labels";
import { t } from "../../shared/i18n/index";
import type { SafetyAssessment } from "../../contracts/llm";

export type { AutoApprovalCategory } from "./capability-registry";

export type AutoApprovalPreset = "none" | "read" | "medium" | "wide" | "custom";

export type AutoApprovalPolicy = {
  categories: AutoApprovalCategory[];
  allowMediumRisk: boolean;
  // El perfil amplio permite operaciones de riesgo alto (por ejemplo,
  // borrados dentro del workspace) solo si el LLM las considera no dañinas.
  allowHighRisk: boolean;
  // Permite código inline/heredocs si el LLM confirma que no son dañinos.
  allowInlineExecution: boolean;
  preset: AutoApprovalPreset;
  minLlmConfidence: number;
  // Marca de activación para estado/auditoría. La política no caduca sola:
  // permanece activa hasta reinicio, desactivación o cambio de modelo/LLM.
  enabledAt: number;
};

export type AutoApprovalIntegrity = {
  hasCommand: boolean;
  truncated: boolean;
  analysisSafe: boolean;
};

export type AutoApprovalDecision = {
  decision: "approve" | "deny" | "manual";
  reason: string;
  /** Capacidades que impidieron la autoaprobación, si el bloqueo fue por política. */
  blockedCapabilities?: Capability[];
  /**
   * Capacidades que el precheck no puede resolver por sí solo y que debe
   * confirmar el LLM. Hoy solo se usa para `unknown` en el perfil amplio.
   */
  deferredCapabilities?: Capability[];
};

/**
 * Confianza reforzada por defecto para la única excepción que permite
 * autoaprobar un `unknown` local: perfil amplio y LLM con decisión clara.
 * Se puede ajustar con GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT.
 */
export const DEFAULT_WIDE_UNKNOWN_MIN_CONFIDENCE = 0.85;

export function wideUnknownMinConfidence(): number {
  const percent = Number(CONFIG.WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT);
  if (!Number.isFinite(percent)) return DEFAULT_WIDE_UNKNOWN_MIN_CONFIDENCE;
  return Math.max(0, Math.min(1, percent / 100));
}

/**
 * Capacidades que el LLM puede añadir sin romper la excepción de `unknown`.
 * Es una lista deliberadamente estrecha: si el modelo ve escritura, red,
 * instalación, inline o cualquier riesgo concreto que el AST no vio, la
 * solicitud vuelve a manual.
 */
const UNKNOWN_EXCEPTION_SAFE_ADDITIONS: ReadonlySet<Capability> = new Set<Capability>([
  "fs.read",
  "fs.meta",
  "git.read",
  "tests",
  "runtime",
  "env.path",
]);

export const AUTO_APPROVAL_CATEGORIES: readonly AutoApprovalCategory[] = [
  "read",
  "edit",
  "delete",
  "tests",
  "runtime",
  "bash",
  "network",
  "install",
  "config",
  "toolchain",
];

export function categoryLabel(category: AutoApprovalCategory): string {
  return t(`auto.category.${category}` as Parameters<typeof t>[0]);
}

export const READ_ACTIVATION_CATEGORIES: readonly AutoApprovalCategory[] = ["read"];

export const MEDIUM_ACTIVATION_CATEGORIES: readonly AutoApprovalCategory[] = [
  "read",
  "edit",
  "tests",
  "install",
  "runtime",
];

/**
 * Perfil amplio: añade borrado, shell y red. El LLM sigue revisando cada
 * solicitud; las capacidades críticas y secretas continúan vetadas.
 */
export const WIDE_ACTIVATION_CATEGORIES: readonly AutoApprovalCategory[] = [
  "read",
  "edit",
  "delete",
  "tests",
  "runtime",
  "bash",
  "network",
  "install",
];

export const DEFAULT_AUTO_APPROVAL_POLICY: AutoApprovalPolicy = {
  categories: ["read"],
  allowMediumRisk: false,
  allowHighRisk: false,
  allowInlineExecution: false,
  preset: "none",
  minLlmConfidence: 0.8,
  enabledAt: 0,
};

/**
 * Capacidades estructurales que resuelve mejor el AST local. El LLM tiende a
 * repetirlas o a inflarlas al analizar comandos de proyecto; no deben bloquear
 * si el análisis local no las ha detectado.
 */

const CATEGORY_ALIASES: Record<string, AutoApprovalCategory> = {
  read: "read",
  lectura: "read",
  leer: "read",
  lecturas: "read",
  edit: "edit",
  edicion: "edit",
  "edición": "edit",
  write: "edit",
  escribir: "edit",
  delete: "delete",
  borrar: "delete",
  borrado: "delete",
  tests: "tests",
  test: "tests",
  pruebas: "tests",
  build: "tests",
  runtime: "runtime",
  run: "runtime",
  app: "runtime",
  ejecucion: "runtime",
  "ejecución": "runtime",
  bash: "bash",
  shell: "bash",
  exec: "bash",
  ejecutar: "bash",
  network: "network",
  red: "network",
  net: "network",
  install: "install",
  instalar: "install",
  paquetes: "install",
  config: "config",
  configuracion: "config",
  "configuración": "config",
  git: "config",
  toolchain: "toolchain",
  toolchains: "toolchain",
  herramientas: "toolchain",
  path: "toolchain",
};

export function isAutoApprovalCategory(value: string): value is AutoApprovalCategory {
  return (AUTO_APPROVAL_CATEGORIES as readonly string[]).includes(value);
}

export function parseAutoApprovalCategories(input: string): {
  categories: AutoApprovalCategory[];
  unknown: string[];
  all: boolean;
} {
  const tokens = String(input || "")
    .split(/[\s,;]+/)
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
  const categories = new Set<AutoApprovalCategory>();
  const unknown: string[] = [];
  let all = false;

  for (const token of tokens) {
    if (["all", "todo", "todos", "todas"].includes(token)) {
      all = true;
      for (const category of AUTO_APPROVAL_CATEGORIES) categories.add(category);
      continue;
    }
    const category = CATEGORY_ALIASES[token];
    if (category) categories.add(category);
    else unknown.push(token);
  }

  return { categories: [...categories], unknown, all };
}

export function presetForCategories(
  categories: readonly AutoApprovalCategory[],
): AutoApprovalPreset {
  const same = (expected: readonly AutoApprovalCategory[]) =>
    categories.length === expected.length && expected.every((item) => categories.includes(item));
  if (same(READ_ACTIVATION_CATEGORIES)) return "read";
  if (same(MEDIUM_ACTIVATION_CATEGORIES)) return "medium";
  if (same(WIDE_ACTIVATION_CATEGORIES)) return "wide";
  return categories.length ? "custom" : "none";
}

export function presetLabel(preset: AutoApprovalPreset): string {
  return t(`auto.preset.${preset}` as any);
}

export function describeAutoApprovalPolicy(policy: AutoApprovalPolicy): string {
  if (!policy.enabledAt) return t("auto.status.disabled");
  const categories = policy.categories.length
    ? policy.categories.map((category) => categoryLabel(category)).join(", ")
    : t("auto.policy.none");
  return t("auto.policy.summary", {
    preset: presetLabel(policy.preset),
    categories,
    risk: policy.allowHighRisk
      ? t("auto.policy.risk_high")
      : policy.allowMediumRisk
        ? t("auto.policy.risk_medium")
        : t("auto.policy.risk_low"),
  });
}

/**
 * Las capacidades por categoría viven en el registro declarativo. Se
 * reexportan aquí para conservar la API del módulo de política.
 */
export { capabilitiesForCategories };

export function capabilityCategory(capability: Capability): AutoApprovalCategory | null {
  return categoryOf(capability);
}

export function normalizeAssessmentCapability(value: string): Capability | null {
  const normalized = String(value || "").trim().toLowerCase();
  if (isCapability(normalized)) return normalized;
  // El modelo puede usar nombres humanos; cualquier valor no reconocido se
  // trata como desconocido, nunca como inofensivo.
  return normalized ? "unknown" : null;
}

/**
 * Separa las capacidades que el LLM añade de las que solo repiten ruido
 * estructural ya resuelto por el AST local. El informe de desarrollo usa esta
 * clasificación para revisar si el prompt o el analizador necesitan ajustes.
 */
export function classifyLlmCapabilities(
  localCapabilities: readonly Capability[],
  assessmentCapabilities: readonly string[],
  policy: AutoApprovalPolicy | null,
  options: { strict?: boolean } = {},
): { added: Capability[]; ignored: Capability[] } {
  const local = new Set<Capability>(localCapabilities);
  const added = new Set<Capability>();
  const ignored = new Set<Capability>();
  for (const raw of assessmentCapabilities) {
    const capability = normalizeAssessmentCapability(raw);
    if (!capability || local.has(capability)) continue;
    // Con `unknown` local no se puede confiar en el ruido estructural: lo que
    // el LLM detecte de más se evalúa como riesgo real.
    if (options.strict) {
      added.add(capability);
      continue;
    }
    const authority = llmAuthorityOf(capability);
    if (authority === "local") {
      ignored.add(capability);
      continue;
    }
    if (authority === "advisory-medium" && policy?.allowMediumRisk) {
      ignored.add(capability);
      continue;
    }
    added.add(capability);
  }
  return { added: [...added], ignored: [...ignored] };
}

/**
 * La excepción de `unknown` solo existe en el perfil amplio completo. El
 * precheck la difiere al LLM; el veto final sigue estando en
 * `evaluateAutoApproval`.
 */
function isDeferrableUnknown(policy: AutoApprovalPolicy, capability: Capability): boolean {
  return (
    capability === "unknown" &&
    policy.preset === "wide" &&
    policy.allowMediumRisk &&
    policy.allowHighRisk
  );
}

/**
 * Comprobaciones que no necesitan llamar al LLM. Si no pasan, no se gasta una
 * petición y la solicitud queda manual.
 */
export function precheckAutoApproval(input: {
  recommendation: PermissionRecommendation;
  capabilities: Capability[];
  integrity: AutoApprovalIntegrity;
  policy: AutoApprovalPolicy;
  // Conservado por compatibilidad con llamadores antiguos; ya no caduca.
  now?: number;
}): AutoApprovalDecision {
  const { recommendation, capabilities, integrity, policy } = input;

  if (!policy.enabledAt) {
    return { decision: "manual", reason: t("auto.reason.inactive") };
  }
  if (!policy.categories.length) {
    return { decision: "manual", reason: t("auto.reason.no_categories") };
  }
  if (!integrity.hasCommand) {
    return { decision: "manual", reason: t("auto.reason.no_command") };
  }
  if (integrity.truncated) {
    return { decision: "manual", reason: t("auto.reason.truncated") };
  }
  if (!integrity.analysisSafe) {
    return { decision: "manual", reason: t("auto.reason.unsafe_redaction") };
  }
  if (!capabilities.length) {
    return { decision: "manual", reason: t("auto.reason.no_capabilities") };
  }
  if (recommendation.decision === "deny") {
    return { decision: "manual", reason: t("auto.reason.local_deny") };
  }
  if (recommendation.risk === "crítico") {
    return { decision: "manual", reason: t("auto.reason.critical_risk") };
  }

  const alwaysLow = recommendation.decision === "always" && recommendation.risk === "bajo";
  // Una lectura pura sin patrones de «Siempre» se degrada a `once/medio`, pero
  // sigue siendo una capacidad de solo lectura: se permite con la categoría
  // `read` sin exigir el modo de riesgo medio.
  const readOnlyCapabilities =
    capabilities.length > 0 &&
    capabilities.every((capability) => capability === "fs.read" || capability === "git.read");
  const mediumAllowed =
    recommendation.decision === "once" &&
    recommendation.risk === "medio" &&
    (policy.allowMediumRisk || readOnlyCapabilities);
  // El perfil amplio permite riesgo alto (borrados acotados, ejecución de
  // código inline...) pero solo si después el LLM confirma que no es dañino.
  const highAllowed =
    recommendation.decision === "once" &&
    recommendation.risk === "alto" &&
    policy.allowHighRisk;
  if (!alwaysLow && !mediumAllowed && !highAllowed) {
    return {
      decision: "manual",
      reason:
        recommendation.risk === "alto"
          ? t("auto.reason.high_risk_profile")
          : t("auto.reason.low_risk_only"),
    };
  }

  const blockedCapabilities: Capability[] = [];
  const deferredCapabilities: Capability[] = [];
  for (const capability of capabilities) {
    if (NEVER_AUTO_APPROVE.has(capability)) {
      if (isDeferrableUnknown(policy, capability)) {
        deferredCapabilities.push(capability);
        continue;
      }
      blockedCapabilities.push(capability);
      continue;
    }
    if (capability === "proc.inline" && !policy.allowInlineExecution) {
      blockedCapabilities.push(capability);
      continue;
    }
    const category = capabilityCategory(capability);
    if (!category || !policy.categories.includes(category)) {
      blockedCapabilities.push(capability);
    }
  }
  // El perfil amplio permite ejecutar código del workspace y código inline.
  // Un proc.exec suelto (ssh, find -exec, xargs sh...) sigue siendo manual
  // salvo que el propio comando sea inline y el perfil lo permita.
  if (
    policy.preset === "wide" &&
    capabilities.includes("proc.exec") &&
    !capabilities.includes("runtime") &&
    !(capabilities.includes("proc.inline") && policy.allowInlineExecution)
  ) {
    blockedCapabilities.push("proc.exec");
  }
  if (blockedCapabilities.length) {
    const unique = [...new Set(blockedCapabilities)];
    return {
      decision: "manual",
      reason: t("auto.reason.capabilities_outside", {
        capabilities: capabilityLabels(unique).join(", "),
      }),
      blockedCapabilities: unique,
    };
  }

  return deferredCapabilities.length
    ? {
        decision: "approve",
        reason: t("auto.reason.precheck_unknown"),
        deferredCapabilities: [...new Set(deferredCapabilities)],
      }
    : { decision: "approve", reason: t("auto.reason.precheck_ok") };
}

/**
 * Decisión final. El LLM solo puede añadir capacidades o vetar. Si su hash no
 * coincide con el comando real, el resultado es manual (posible inyección o
 * truncación).
 */
export function evaluateAutoApproval(input: {
  recommendation: PermissionRecommendation;
  capabilities: Capability[];
  integrity: AutoApprovalIntegrity;
  policy: AutoApprovalPolicy;
  assessment: SafetyAssessment;
  commandHash: string;
  now: number;
}): AutoApprovalDecision {
  const precheck = precheckAutoApproval(input);
  if (precheck.decision !== "approve") return precheck;

  const { assessment, policy, commandHash } = input;
  if (assessment.decision === "deny") {
    return { decision: "deny", reason: assessment.reason || t("auto.reason.llm_deny") };
  }
  if (assessment.decision !== "approve") {
    return { decision: "manual", reason: t("auto.reason.llm_unclear") };
  }
  if (assessment.confidence < policy.minLlmConfidence) {
    return {
      decision: "manual",
      reason: t("auto.reason.confidence_low", {
        confidence: assessment.confidence.toFixed(2),
        threshold: policy.minLlmConfidence,
      }),
    };
  }
  if (!assessment.commandHash || assessment.commandHash !== commandHash) {
    return { decision: "manual", reason: t("auto.reason.hash_mismatch") };
  }

  const deferred = new Set<Capability>(precheck.deferredCapabilities || []);
  const hasDeferredUnknown = deferred.has("unknown");
  const unknownThreshold = Math.max(policy.minLlmConfidence, wideUnknownMinConfidence());
  if (hasDeferredUnknown && assessment.confidence < unknownThreshold) {
    return {
      decision: "manual",
      reason: t("auto.reason.unknown_confidence_low", {
        confidence: assessment.confidence.toFixed(2),
        threshold: unknownThreshold.toFixed(2),
      }),
    };
  }

  // Unión de capacidades: el LLM solo puede añadir restricciones. Las
  // capacidades estructurales que el AST local no ha detectado se consideran
  // ruido del modelo y no bloquean; los riesgos concretos sí se añaden. Con
  // `unknown` local no se ignora nada: el AST no pudo ver el comando completo.
  const union = new Set<Capability>(input.capabilities);
  const classified = classifyLlmCapabilities(input.capabilities, assessment.capabilities, policy, {
    strict: hasDeferredUnknown,
  });
  if (hasDeferredUnknown) {
    for (const capability of classified.added) {
      if (!UNKNOWN_EXCEPTION_SAFE_ADDITIONS.has(capability)) {
        return {
          decision: "manual",
          reason: t("auto.reason.unknown_added_capability", {
            capability: capabilityLabels([capability])[0] || capability,
          }),
        };
      }
    }
  }
  for (const capability of classified.added) union.add(capability);
  for (const capability of union) {
    if (capability === "unknown" && hasDeferredUnknown) continue;
    // `env.path` es una adición estructural admitida por la excepción de
    // `unknown` aunque la categoría `toolchain` no esté activa en el perfil
    // amplio. No se ignora fuera de esa excepción.
    if (hasDeferredUnknown && capability === "env.path") continue;
    if (NEVER_AUTO_APPROVE.has(capability)) {
      return {
        decision: "manual",
        reason: t("auto.reason.capability_never", {
          capability: capabilityLabels([capability])[0] || capability,
        }),
      };
    }
    if (capability === "proc.inline" && !policy.allowInlineExecution) {
      return { decision: "manual", reason: t("auto.reason.inline_outside") };
    }
    const category = capabilityCategory(capability);
    if (!category || !policy.categories.includes(category)) {
      return {
        decision: "manual",
        reason: t("auto.reason.capability_outside", {
          capability: capabilityLabels([capability])[0] || capability,
        }),
      };
    }
  }
  if (
    policy.preset === "wide" &&
    union.has("proc.exec") &&
    !union.has("runtime") &&
    !(union.has("proc.inline") && policy.allowInlineExecution)
  ) {
    return {
      decision: "manual",
      reason: t("auto.reason.proc_exec_manual"),
    };
  }

  const reason = assessment.reason || t("auto.reason.policy_ok");
  return {
    decision: "approve",
    reason: hasDeferredUnknown
      ? t("auto.reason.unknown_exception", { reason })
      : reason,
    ...(hasDeferredUnknown ? { deferredCapabilities: ["unknown"] } : {}),
  };
}
