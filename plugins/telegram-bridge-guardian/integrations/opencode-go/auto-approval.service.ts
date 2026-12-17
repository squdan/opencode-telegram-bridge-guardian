/*
 * Autoaprobación asistida por OpenCode Go.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La funcionalidad está desactivada por defecto en cada arranque y cada vez que
 * cambia el modelo LLM. Solo se activa cuando el usuario pulsa el botón o usa
 * /autoaprobar. Desde la revisión de seguridad, el LLM ya NO es la autoridad:
 *
 *   autoaprobar = política determinista explícita + capacidades permitidas
 *                 + precheck + análisis LLM (que solo puede vetar o añadir
 *                   capacidades, nunca reducir el riesgo)
 *
 * No hay caducidad temporal ni límite de frecuencia; cada decisión queda auditada.
 */
import { randomBytes } from "node:crypto";
import { callbackData } from "../../shared/callback-data";
import { t } from "../../shared/i18n/index";
import { capabilityLabels } from "../../shared/capability-labels";
import { describeOpenCodeGoError, isAuthError, isBudgetError, OpenCodeGoError } from "./client";
import type { PermissionSafetyInput, SafetyAssessment } from "./auto-approval-prompt";
import type { PermissionRecommendation } from "../../opencode/policy/permission-risk";
import type { Capability } from "../../opencode/policy/capabilities";
import {
  AUTO_APPROVAL_CATEGORIES,
  categoryLabel,
  MEDIUM_ACTIVATION_CATEGORIES,
  READ_ACTIVATION_CATEGORIES,
  WIDE_ACTIVATION_CATEGORIES,
  DEFAULT_AUTO_APPROVAL_POLICY,
  capabilitiesForCategories,
  describeAutoApprovalPolicy,
  evaluateAutoApproval,
  parseAutoApprovalCategories,
  presetForCategories,
  presetLabel,
  precheckAutoApproval,
  wideUnknownMinConfidence,
  type AutoApprovalCategory,
  type AutoApprovalDecision,
  type AutoApprovalIntegrity,
  type AutoApprovalPolicy,
  type AutoApprovalPreset,
} from "../../opencode/policy/auto-approval-policy";
import type { PluginServices } from "../../kernel/plugin-services";

export type AutoApprovalInput = PermissionSafetyInput & {
  recommendation: PermissionRecommendation;
  capabilities: Capability[];
  integrity: AutoApprovalIntegrity;
};

export type AutoApprovalEvaluation =
  | { kind: "approve"; assessment: SafetyAssessment }
  | { kind: "deny"; reason: string; assessment?: SafetyAssessment }
  | {
      kind: "manual";
      reason: string;
      assessment?: SafetyAssessment;
      /** Bloqueo de política: no es un fallo técnico del análisis. */
      blocked?: boolean;
    };

type AutoApprovalStatus = "disabled" | "awaiting-confirmation" | "enabled" | "unavailable";

const CONFIRMATION_TTL_MS = 15 * 60 * 1000;
const MAX_CONSECUTIVE_FAILURES = 3;
const MESSAGE_LINE_MAX = 56;
const SECTION_RULE = "────────────────────";

type MessageSection = { heading: string; lines: string[] };

/** Envuelve una línea por palabras; las continuaciones de viñeta se indentan. */
function wrapLine(line: string, max = MESSAGE_LINE_MAX): string[] {
  if (!line || line.length <= max) return [line];
  const indent = /^•\s/.test(line) ? "  " : "";
  const words = line.trim().split(/\s+/);
  const result: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= max) {
      current += ` ${word}`;
    } else {
      result.push(current);
      current = indent + word;
    }
  }
  if (current) result.push(current);
  return result;
}

/** Compone un mensaje de Telegram con secciones separadas por líneas en blanco. */
function formatSections(title: string, sections: MessageSection[]): string {
  const body = sections
    .map((section) =>
      [section.heading, ...section.lines.flatMap((line) => wrapLine(line))].join("\n"),
    )
    .join("\n\n");
  return `${title}\n${SECTION_RULE}\n\n${body}`;
}

/** Qué acepta cada uno de los tres botones de activación. */
function activationOptionsLines(): string[] {
  return [
    t("auto.activate.title"),
    t("auto.activate.read_only"),
    t("auto.activate.low_risk"),
    t("auto.activate.capabilities", {
      caps: capabilityLabels(capabilitiesForCategories(READ_ACTIVATION_CATEGORIES)).join(", "),
    }),
    "",
    t("auto.activate.medium_title"),
    t("auto.activate.medium_read_edit"),
    t("auto.activate.medium_tests"),
    t("auto.activate.medium_install"),
    t("auto.activate.medium_runtime"),
    t("auto.activate.medium_once"),
    "",
    t("auto.activate.wide_title"),
    t("auto.activate.wide_delete"),
    t("auto.activate.wide_inline"),
    t("auto.activate.wide_network"),
    t("auto.activate.wide_keep"),
    "",
    t("auto.activate.medium_warning"),
    t("auto.activate.wide_warning"),
  ];
}

/** Límites que nunca se relajan, independientemente del botón elegido. */
function neverAutoApproveLines(): string[] {
  return [t("auto.never.delete"), t("auto.never.secrets")];
}

/** Frecuencia máxima y confianza mínima comunes a ambos presets. */
function commonLimitsLines(): string[] {
  const confidence = Math.round(DEFAULT_AUTO_APPROVAL_POLICY.minLlmConfidence * 100);
  return [
    t("auto.limits.no_expiry"),
    t("auto.limits.confidence", { confidence }),
    t("auto.limits.unknown_confidence", {
      confidence: Math.round(wideUnknownMinConfidence() * 100),
    }),
  ];
}

/** ¿La política activa ya cubre el preset de riesgo medio? */
function isMediumPreset(policy: AutoApprovalPolicy): boolean {
  return (
    policy.allowMediumRisk &&
    MEDIUM_ACTIVATION_CATEGORIES.every((category) => policy.categories.includes(category))
  );
}

/** ¿La política activa ya cubre el preset amplio? */
function isWidePreset(policy: AutoApprovalPolicy): boolean {
  return (
    policy.allowMediumRisk &&
    policy.allowHighRisk &&
    policy.allowInlineExecution &&
    WIDE_ACTIVATION_CATEGORIES.every((category) => policy.categories.includes(category))
  );
}

/** Detalle de una política ya activa. */
function activePolicyLines(policy: AutoApprovalPolicy): string[] {
  const capabilities = capabilitiesForCategories(policy.categories);
  return [
    t("auto.policy.preset", { preset: presetLabel(policy.preset) }),
    t("auto.policy.categories", {
      categories: policy.categories.length
        ? policy.categories.map((category) => categoryLabel(category)).join(", ")
        : t("auto.policy.none"),
    }),
    t("auto.policy.capabilities", {
      caps: capabilities.length ? capabilityLabels(capabilities).join(", ") : t("auto.policy.none"),
    }),
    t("auto.policy.risk", {
      risk: policy.allowHighRisk
        ? t("auto.policy.risk_high")
        : policy.allowMediumRisk
          ? t("auto.policy.risk_medium")
          : t("auto.policy.risk_low"),
    }),
    t("auto.limits.confidence", {
      confidence: Math.round(policy.minLlmConfidence * 100),
    }),
    t("auto.limits.unknown_confidence", {
      confidence: Math.round(wideUnknownMinConfidence() * 100),
    }),
  ];
}

function authorizationRulesLines(): string[] {
  return [
    t("auto.auth.llm"),
    t("auto.auth.deterministic"),
    t("auto.auth.full_command"),
    t("auto.auth.manual"),
  ];
}

function availableCategoriesLines(): string[] {
  return [
    t("auto.categories.list1"),
    t("auto.categories.list2"),
    t("auto.categories.expand"),
    t("auto.categories.medium"),
    t("auto.categories.wide"),
  ];
}

export class PermissionAutoApprovalService {
  private status: AutoApprovalStatus = "disabled";
  private confirmedModelID = "";
  private promptedModelID = "";
  private confirmationToken = "";
  private confirmationExpiresAt = 0;
  private consecutiveFailures = 0;
  private lastError = "";
  private lastBudgetWarningAt = 0;
  private generation = 0;
  private policy: AutoApprovalPolicy = { ...DEFAULT_AUTO_APPROVAL_POLICY };
  private readonly services: PluginServices;

  constructor(services: PluginServices) {
    this.services = services;
  }

  isEnabled(): boolean {
    if (
      this.status !== "enabled" ||
      !this.confirmedModelID ||
      !this.services.llmAnalysis?.canAnalyze?.() ||
      this.currentModelID() !== this.confirmedModelID
    )
      return false;
    return this.policy.enabledAt > 0;
  }

  /**
   * Motivo legible por el que la autoaprobación no está actuando. Devuelve ""
   * solo si está efectivamente activa. No hay caducidad temporal.
   */
  inactiveReason(): string {
    if (!this.services.llmAnalysis?.isEnabled?.()) return "";
    if (this.isEnabled()) return "";
    if (!this.services.llmAnalysis?.canAnalyze?.()) {
      return this.status === "unavailable" && this.lastError
        ? t("auto.inactive.go_unavailable", { reason: this.lastError })
        : t("auto.inactive.no_key_or_model");
    }
    if (this.status === "enabled" && this.currentModelID() !== this.confirmedModelID) {
      return t("auto.inactive.model_changed");
    }
    if (this.status === "awaiting-confirmation") return t("auto.inactive.awaiting");
    if (this.status === "unavailable") return t("auto.inactive.unavailable", { reason: this.lastError ? `: ${this.lastError}` : "" });
    return t("auto.inactive.disabled");
  }

  currentModelID(): string {
    return String(this.services.llmAnalysis?.currentModelID?.() || "").trim();
  }

  modelLabel(): string {
    return this.currentModelID() || this.confirmedModelID || "modelo no seleccionado";
  }

  policySnapshot(): AutoApprovalPolicy {
    return { ...this.policy, categories: [...this.policy.categories] };
  }

  statusLabel(): string {
    const headline = this.statusHeadline();
    if (this.isEnabled()) {
      return `${headline} · ${this.modelLabel()} · ${describeAutoApprovalPolicy(this.policy)}`;
    }
    return headline;
  }

  private statusHeadline(): string {
    if (!this.services.llmAnalysis?.isEnabled?.()) return t("auto.status.no_key");
    if (this.isEnabled()) return t("auto.status.enabled");
    if (this.status === "enabled") {
      return this.services.llmAnalysis?.canAnalyze?.()
        ? t("auto.status.model_changed")
        : t("auto.status.model_unavailable");
    }
    if (this.status === "awaiting-confirmation") return t("auto.status.awaiting");
    if (this.status === "unavailable") {
      return t("auto.status.unavailable", { reason: this.lastError ? ` · ${this.lastError}` : "" });
    }
    return t("auto.status.disabled");
  }

  /**
   * Se invoca cuando el modelo LLM queda validado. En el arranque siempre se
   * parte de desactivada y se ofrece el botón «Activar». Un cambio de modelo invalida
   * la activación anterior y las categorías.
   */
  async onModelReady(modelID: string, options: { startup?: boolean } = {}): Promise<void> {
    const model = String(modelID || "").trim();
    if (!model) return;

    const hadPromptedModel = Boolean(this.promptedModelID);
    const changed = Boolean(this.promptedModelID && this.promptedModelID !== model);
    if (options.startup || changed) {
      this.resetToDisabled(model);
      this.promptedModelID = model;
      this.generation += 1;
      await this.requestActivation(options.startup ? "startup" : "model-change");
      return;
    }

    this.promptedModelID = model;
    if (!hadPromptedModel) {
      await this.requestActivation("startup");
      return;
    }
    if (this.status === "unavailable") {
      this.resetToDisabled(model);
      this.generation += 1;
      await this.requestActivation("recovered");
    }
  }

  async onLlmUnavailable(reason: string): Promise<void> {
    const wasEnabled = this.status === "enabled";
    this.status = "unavailable";
    this.confirmedModelID = "";
    this.confirmationToken = "";
    this.confirmationExpiresAt = 0;
    this.lastError = String(reason || "").trim();
    this.generation += 1;
    this.policy = { ...DEFAULT_AUTO_APPROVAL_POLICY };
    if (wasEnabled) {
      await this.sendMessage(
        t("auto.msg.disabled_no_go", { reason: this.lastError || t("common.unavailable") }),
      );
    }
  }

  async handleCallback(
    action: "on" | "on-medium" | "on-wide" | "off",
    token: string,
  ): Promise<void> {
    if (
      !this.confirmationToken ||
      token !== this.confirmationToken ||
      Date.now() > this.confirmationExpiresAt
    ) {
      await this.sendMessage(
        t("auto.msg.expired"),
      );
      return;
    }

    if (action === "off") {
      await this.disableFromCommand();
      return;
    }

    if (!this.services.llmAnalysis?.canAnalyze?.()) {
      this.confirmationToken = "";
      this.confirmationExpiresAt = 0;
      await this.sendMessage(
        t("auto.msg.cannot_enable"),
      );
      return;
    }

    // Cada botón activa un preset completo. El perfil amplio permite borrado,
    // código inline y red, pero el LLM sigue vetando cada solicitud.
    const wide = action === "on-wide";
    const medium = action === "on-medium";
    const categories = wide
      ? WIDE_ACTIVATION_CATEGORIES
      : medium
        ? MEDIUM_ACTIVATION_CATEGORIES
        : READ_ACTIVATION_CATEGORIES;
    this.policy = {
      ...DEFAULT_AUTO_APPROVAL_POLICY,
      categories: [...categories],
      allowMediumRisk: wide || medium,
      allowHighRisk: wide,
      allowInlineExecution: wide,
      preset: wide ? "wide" : medium ? "medium" : "read",
      enabledAt: Date.now(),
    };
    this.status = "enabled";
    this.confirmedModelID = this.currentModelID();
    this.promptedModelID = this.confirmedModelID;
    this.consecutiveFailures = 0;
    this.lastError = "";
    this.confirmationToken = "";
    this.confirmationExpiresAt = 0;
    this.generation += 1;
    await this.services.auditLog?.recordPolicy?.({
      kind: "policy-change",
      reason: wide
        ? t("auto.reason.button_wide")
        : medium
          ? t("auto.reason.button_medium")
          : t("auto.reason.button_read"),
    });
    await this.sendMessage(
      formatSections(t("auto.msg.enabled_title"), [
        {
          heading: t("auto.heading.status"),
          lines: [
            t("auto.msg.enabled_model", { model: this.confirmedModelID }),
            wide
              ? t("auto.msg.enabled_wide")
              : medium
                ? t("auto.msg.enabled_medium")
                : t("auto.msg.enabled_read"),
          ],
        },
        { heading: t("auto.heading.policy"), lines: activePolicyLines(this.policy) },
        { heading: t("auto.heading.categories"), lines: availableCategoriesLines() },
      ]),
    );
  }

  /**
   * Sintaxis: /autoaprobar [on [categorías] | off | medio on|off | status].
   * Las categorías son: read, edit, delete, tests,
   * runtime, bash, network, install, config o all.
   */
  async enableFromCommand(args = ""): Promise<string> {
    const tokens = String(args || "")
      .trim()
      .toLowerCase()
      .split(/[\s,]+/)
      .filter(Boolean);
    const first = tokens[0] || "";

    if (!first || ["status", "estado"].includes(first)) {
      return this.statusLabel();
    }

    if (["off", "no", "desactivar", "disable"].includes(first)) {
      return this.disableFromCommand();
    }

    if (["medio", "medium", "riesgo"].includes(first)) {
      const enabled = !["off", "no", "false", "0"].includes(tokens[1] || "on");
      this.policy.allowMediumRisk = enabled;
      await this.services.auditLog?.recordPolicy?.({
        kind: "policy-change",
          reason: `riesgoMedio=${enabled}`,
      });
      return enabled
        ? t("auto.cmd.medium_on")
        : t("auto.cmd.medium_off");
    }

    const wideShortcut = ["amplio", "wide", "extendido"].includes(first);
    if (wideShortcut && ["off", "no", "false", "0"].includes(tokens[1] || "")) {
      return this.disableFromCommand();
    }
    if (!wideShortcut && !["on", "si", "sí", "activar", "enable"].includes(first)) {
      return (
        t("auto.cmd.usage", { categories: AUTO_APPROVAL_CATEGORIES.join(", ") })
      );
    }

    if (!this.services.llmAnalysis?.isEnabled?.()) {
      return t("auto.cmd.not_configured");
    }
    if (!this.services.llmAnalysis?.canAnalyze?.()) {
      return t("auto.cmd.not_connected");
    }

    let categories: AutoApprovalCategory[];
    let preset: AutoApprovalPreset;
    if (wideShortcut) {
      categories = [...WIDE_ACTIVATION_CATEGORIES];
      preset = "wide";
    } else {
      const parsed = parseAutoApprovalCategories(tokens.slice(1).join(" "));
      if (parsed.unknown.length) {
        return t("auto.cmd.unknown_categories", { unknown: parsed.unknown.join(", "), categories: AUTO_APPROVAL_CATEGORIES.join(", ") });
      }
      categories = parsed.categories.length ? parsed.categories : ["read"];
      preset = presetForCategories(categories);
    }

    const wide = wideShortcut || preset === "wide";
    this.policy = {
      ...DEFAULT_AUTO_APPROVAL_POLICY,
      categories,
      allowMediumRisk: wide || preset === "medium" || this.policy.allowMediumRisk,
      allowHighRisk: wide,
      allowInlineExecution: wide,
      preset,
      enabledAt: Date.now(),
    };
    this.status = "enabled";
    this.confirmedModelID = this.currentModelID();
    this.promptedModelID = this.confirmedModelID;
    this.consecutiveFailures = 0;
    this.lastError = "";
    this.confirmationToken = "";
    this.confirmationExpiresAt = 0;
    this.generation += 1;
    await this.services.auditLog?.recordPolicy?.({
      kind: "policy-change",
      reason: `activación por comando: ${categories.join(", ")}; medio=${this.policy.allowMediumRisk}`,
    });

    const warnings = categories.some((category) =>
      ["bash", "network", "install", "config", "delete", "runtime"].includes(category),
    );
    const sections: MessageSection[] = [
      {
        heading: t("auto.heading.status"),
        lines: [t("auto.msg.enabled_model", { model: this.confirmedModelID }), t("auto.msg.active_until_restart")],
      },
      { heading: t("auto.heading.policy"), lines: activePolicyLines(this.policy) },
    ];
    if (warnings) {
      sections.push({
        heading: t("auto.heading.warning"),
        lines: [
          t("auto.msg.risk_categories"),
          t("auto.msg.policy_authorizes"),
          t("auto.msg.not_sandbox"),
        ],
      });
    }
    return formatSections(t("auto.msg.enabled_title"), sections);
  }

  async disableFromCommand(): Promise<string> {
    this.status = "disabled";
    this.confirmedModelID = "";
    this.consecutiveFailures = 0;
    this.confirmationToken = "";
    this.confirmationExpiresAt = 0;
    this.generation += 1;
    this.policy = { ...DEFAULT_AUTO_APPROVAL_POLICY };
    await this.services.auditLog?.recordPolicy?.({
      kind: "policy-reset",
      reason: t("auto.reason.manual_disabled"),
    });
    return t("auto.msg.disabled_manual");
  }

  async sendStatusWithButtons(): Promise<void> {
    this.confirmationToken = randomBytes(6).toString("hex");
    this.confirmationExpiresAt = Date.now() + CONFIRMATION_TTL_MS;
    const canEnable = Boolean(this.services.llmAnalysis?.canAnalyze?.());
    const enabled = this.isEnabled();
    const rows: Array<Array<{ text: string; callback_data: string }>> = [];
    if (enabled) {
      rows.push([
        { text: t("auto.button.disable"), callback_data: callbackData("aa", "off", this.confirmationToken) },
      ]);
      if (!isWidePreset(this.policy)) {
        if (!isMediumPreset(this.policy)) {
          rows.push([
            {
              text: t("auto.button.widen"),
              callback_data: callbackData("aa", "on-medium", this.confirmationToken),
            },
          ]);
        }
        rows.push([
          {
            text: t("auto.button.widen_wide"),
            callback_data: callbackData("aa", "on-wide", this.confirmationToken),
          },
        ]);
      }
    } else if (canEnable) {
      rows.push([{ text: t("auto.button.activate"), callback_data: callbackData("aa", "on", this.confirmationToken) }]);
      rows.push([
        {
          text: t("auto.button.activate_medium"),
          callback_data: callbackData("aa", "on-medium", this.confirmationToken),
        },
      ]);
      rows.push([
        {
          text: t("auto.button.activate_wide"),
          callback_data: callbackData("aa", "on-wide", this.confirmationToken),
        },
      ]);
    }

    const sections: MessageSection[] = [
      {
        heading: t("auto.heading.status"),
        lines: [t("auto.status.line", { status: this.statusHeadline() }), t("auto.msg.enabled_model", { model: this.modelLabel() })],
      },
    ];
    if (enabled) {
      sections.push({ heading: t("auto.heading.policy"), lines: activePolicyLines(this.policy) });
    } else {
      sections.push(
        { heading: t("auto.heading.options"), lines: activationOptionsLines() },
        { heading: t("auto.heading.never"), lines: neverAutoApproveLines() },
        { heading: t("auto.heading.limits"), lines: commonLimitsLines() },
      );
    }
    sections.push(
      { heading: t("auto.heading.auth"), lines: authorizationRulesLines() },
      { heading: t("auto.heading.categories"), lines: availableCategoriesLines() },
      {
        heading: t("auto.heading.actions"),
        lines: enabled
          ? [
              ...(isMediumPreset(this.policy) || isWidePreset(this.policy)
                ? []
                : [t("auto.msg.widen_hint")]),
              ...(isWidePreset(this.policy) ? [] : [t("auto.msg.widen_wide_hint")]),
              t("auto.msg.disable_hint"),
            ]
          : [
              t("auto.msg.enable_hint"),
              t("auto.msg.enable_medium_hint"),
              t("auto.msg.enable_wide_hint"),
              t("auto.msg.keep_manual_hint"),
            ],
      },
    );

    await this.sendMessage(
      formatSections(t("auto.title"), sections),
      rows.length ? { inline_keyboard: rows } : undefined,
    );
  }

  /** Precheck sin LLM; se usa para decidir si merece la pena llamar al modelo. */
  precheck(input: {
    recommendation: PermissionRecommendation;
    capabilities: Capability[];
    integrity: AutoApprovalIntegrity;
  }): AutoApprovalDecision {
    if (
      !input?.recommendation ||
      !Array.isArray(input.capabilities) ||
      !input.integrity
    ) {
      return { decision: "manual", reason: "la solicitud no incluye datos suficientes para evaluarla" };
    }
    if (!this.isEnabled()) {
      return { decision: "manual", reason: t("auto.reason.not_active") };
    }
    return precheckAutoApproval({
      ...input,
      policy: this.policy,
      now: Date.now(),
    });
  }

  async evaluate(input: AutoApprovalInput): Promise<AutoApprovalEvaluation> {
    if (
      !input?.recommendation ||
      !Array.isArray(input.capabilities) ||
      !input.integrity ||
      typeof input.commandHash !== "string"
    ) {
      return {
        kind: "manual",
        reason: "la solicitud no incluye datos suficientes para evaluarla",
      };
    }
    if (!this.isEnabled()) {
      return { kind: "manual", reason: t("auto.reason.not_active") };
    }

    const generation = this.generation;
    let assessment: SafetyAssessment;
    try {
      // El análisis se ejecuta aunque el precheck local ya haya bloqueado la
      // autoaprobación: el usuario verá la opinión del LLM en la tarjeta sin
      // tener que pulsar «Analizar solicitud». Nunca autoriza por sí solo.
      assessment = await this.services.llmAnalysis.evaluateSafety({
        projectName: input.projectName,
        branchName: input.branchName,
        sessionID: input.sessionID,
        summary: input.summary,
        command: input.command,
        action: input.action,
        capabilities: input.capabilities,
        workspace: input.workspace,
        userRequest: input.userRequest,
        previousTurn: input.previousTurn,
        safeRoots: input.safeRoots,
        commandHash: input.commandHash,
        policy: {
          preset: this.policy.preset,
          categories: [...this.policy.categories],
          allowMediumRisk: this.policy.allowMediumRisk,
          allowHighRisk: this.policy.allowHighRisk,
          allowInlineExecution: this.policy.allowInlineExecution,
        },
      });
    } catch (error) {
      if (generation !== this.generation || !this.isEnabled()) {
        return { kind: "manual", reason: t("auto.reason.disabled_during_analysis") };
      }
      await this.handleAnalysisFailure(error);
      return {
        kind: "manual",
        reason: describeOpenCodeGoError(error),
      };
    }

    if (generation !== this.generation || !this.isEnabled()) {
      return {
        kind: "manual",
        reason: t("auto.reason.disabled_during_analysis"),
        assessment,
      };
    }

    const precheck = precheckAutoApproval({
      recommendation: input.recommendation,
      capabilities: input.capabilities,
      integrity: input.integrity,
      policy: this.policy,
      now: Date.now(),
    });
    if (precheck.decision !== "approve") {
      return { kind: "manual", reason: precheck.reason, assessment, blocked: true };
    }

    const decision = evaluateAutoApproval({
      recommendation: input.recommendation,
      capabilities: input.capabilities,
      integrity: input.integrity,
      policy: this.policy,
      assessment,
      commandHash: input.commandHash || "",
      now: Date.now(),
    });

    if (decision.decision === "approve") {
      this.consecutiveFailures = 0;
      return { kind: "approve", assessment };
    }
    if (decision.decision === "deny") {
      this.consecutiveFailures = 0;
      return { kind: "deny", reason: decision.reason, assessment };
    }
    // Un bloqueo de política no es un fallo del LLM: no debe acumular fallos
    // ni desactivar la funcionalidad.
    return { kind: "manual", reason: decision.reason, assessment, blocked: true };
  }

  private resetToDisabled(model: string): void {
    this.status = "disabled";
    this.confirmedModelID = "";
    this.consecutiveFailures = 0;
    this.lastError = "";
    this.confirmationToken = "";
    this.confirmationExpiresAt = 0;
    this.promptedModelID = model;
    this.policy = { ...DEFAULT_AUTO_APPROVAL_POLICY };
  }

  private async requestActivation(
    reason: "startup" | "model-change" | "recovered" | "manual",
  ): Promise<void> {
    if (!this.services.llmAnalysis?.canAnalyze?.()) {
      this.status = "unavailable";
      this.lastError = "modelo no validado";
      return;
    }

    this.status = "awaiting-confirmation";
    this.promptedModelID = this.currentModelID();
    this.confirmationToken = randomBytes(6).toString("hex");
    this.confirmationExpiresAt = Date.now() + CONFIRMATION_TTL_MS;

    const intro =
      reason === "model-change"
        ? t("auto.msg.intro_model_change")
        : reason === "recovered"
          ? t("auto.msg.intro_recovered")
          : t("auto.msg.intro_startup");

    await this.sendMessage(
      formatSections(t("auto.title"), [
        { heading: t("auto.heading.status"), lines: [`• ${intro}`, t("auto.msg.enabled_model", { model: this.modelLabel() })] },
        { heading: t("auto.heading.options"), lines: activationOptionsLines() },
        { heading: t("auto.heading.never"), lines: neverAutoApproveLines() },
        { heading: t("auto.heading.limits"), lines: commonLimitsLines() },
        { heading: t("auto.heading.auth"), lines: authorizationRulesLines() },
        { heading: t("auto.heading.categories"), lines: availableCategoriesLines() },
        {
          heading: t("auto.heading.next"),
          lines: [
            t("auto.msg.enable_hint"),
            t("auto.msg.enable_medium_hint"),
            t("auto.msg.enable_wide_hint"),
            t("auto.msg.keep_manual_hint"),
          ],
        },
      ]),
      {
        inline_keyboard: [
          [{ text: t("auto.button.activate"), callback_data: callbackData("aa", "on", this.confirmationToken) }],
          [
            {
              text: t("auto.button.activate_medium"),
              callback_data: callbackData("aa", "on-medium", this.confirmationToken),
            },
          ],
          [
            {
              text: t("auto.button.activate_wide"),
              callback_data: callbackData("aa", "on-wide", this.confirmationToken),
            },
          ],
        ],
      },
    );
  }

  private async handleAnalysisFailure(error: unknown): Promise<void> {
    if (isAuthError(error) || (error instanceof OpenCodeGoError && error.status === 402)) {
      await this.disableAndNotify(
        t("auto.msg.auth"),
      );
      return;
    }
    // Un presupuesto de salida agotado no indica que OpenCode Go esté caído:
    // la solicitud queda manual, pero la autoaprobación sigue activa. Se evita
    // desactivarla tras tres comandos largos consecutivos.
    if (isBudgetError(error)) {
      const now = Date.now();
      if (now - this.lastBudgetWarningAt > 60000) {
        this.lastBudgetWarningAt = now;
        await this.sendMessage(
          t("auto.msg.budget"),
        );
      }
      return;
    }
    await this.handleTransientFailure(describeOpenCodeGoError(error));
  }

  private async handleTransientFailure(reason: string): Promise<void> {
    this.consecutiveFailures += 1;
    this.lastError = reason;
    if (this.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
      await this.disableAndNotify(
        t("auto.msg.consecutive", { count: this.consecutiveFailures, reason }),
      );
      return;
    }
    await this.sendMessage(
      t("auto.msg.transient", { attempt: this.consecutiveFailures, max: MAX_CONSECUTIVE_FAILURES, reason }),
    );
  }

  private async disableAndNotify(reason: string): Promise<void> {
    this.status = "disabled";
    this.confirmedModelID = "";
    this.consecutiveFailures = 0;
    this.confirmationToken = "";
    this.confirmationExpiresAt = 0;
    this.lastError = reason;
    this.generation += 1;
    this.policy = { ...DEFAULT_AUTO_APPROVAL_POLICY };
    await this.services.auditLog?.recordPolicy?.({
      kind: "policy-reset",
      reason,
    });
    await this.sendMessage(t("auto.msg.disabled", { reason }));
  }

  private async sendMessage(
    text: string,
    replyMarkup?: { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> },
  ): Promise<void> {
    if (!this.services.isTelegramReady) return;
    await this.services.telegramClient.sendMessage(text, replyMarkup);
  }
}
