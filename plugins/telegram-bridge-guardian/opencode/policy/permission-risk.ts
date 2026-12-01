/*
 * Adaptador de OpenCode para el análisis genérico de comandos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Toda la clasificación vive en `command-analysis/`. Este archivo solo traduce
 * una solicitud de permiso a `AnalysisRequest` y el resultado a la forma que
 * consumen la tarjeta y la política de autoaprobación.
 */
import {
  analyze,
  isExplicitPathToken,
  isHomePath,
  isInsideWorkspace,
  isNullDevicePath,
  isOutsideWorkspacePath,
  isSecretPath,
  splitShellSegments,
  tokenize,
  type AnalysisResult,
  type ReasonCode,
  type ReasonParams,
  type RiskLevel,
} from "../../command-analysis/index.ts";
import type { CapabilityAnalysis } from "./capabilities";
import { t } from "../../shared/i18n/index";

export type PermissionRecommendationDecision = "always" | "once" | "deny";
export type PermissionRiskLevel = RiskLevel;

export type PermissionRecommendation = {
  decision: PermissionRecommendationDecision;
  risk: PermissionRiskLevel;
  reason: string;
  signals: string[];
  /** Códigos paralelos a `signals`. */
  signalCodes?: ReasonCode[];
  /** Código estable del motivo principal, para i18n y auditoría. */
  code?: ReasonCode;
  params?: ReasonParams;
};

export type PermissionRiskInput = {
  action: string;
  resources: string[];
  command: string;
  savePatterns: string[];
  hasExplicitSavePatterns: boolean;
  savePatternsSafe: boolean;
  workspaceRoot: string;
  // Rutas adicionales que cuentan como workspace a efectos de contención.
  safeRoots?: readonly string[];
  // Rutas de toolchains de confianza (binarios), separadas de safeRoots.
  toolchainRoots?: readonly string[];
  projectScripts?: Readonly<Record<string, string>>;
  projectScriptsKnown?: boolean;
  cwd?: string;
  platform?: string;
  dialect?: string;
  shell?: string;
};

export {
  isExplicitPathToken,
  isHomePath,
  isInsideWorkspace,
  isNullDevicePath,
  isOutsideWorkspacePath,
  isSecretPath,
  splitShellSegments,
  tokenize,
};

function mapDecision(result: AnalysisResult): PermissionRecommendationDecision {
  if (result.verdict === "deny") return "deny";
  if (result.verdict === "allow") return "always";
  return "once";
}

function mapRecommendation(result: AnalysisResult): PermissionRecommendation {
  return {
    decision: mapDecision(result),
    risk: result.risk,
    reason: result.recommendation.reason,
    signals: result.recommendation.signals.length
      ? result.recommendation.signals
      : result.reasons,
    signalCodes: result.recommendation.signalCodes,
    code: result.recommendation.code,
    params: result.recommendation.params,
  };
}

export function recommendPermission(input: PermissionRiskInput): PermissionRecommendation {
  return mapRecommendation(analyzePermissionResult(input));
}

/**
 * Calcula recomendación y capacidades con un único recorrido del analizador.
 * Antes se llamaba a `recommendPermission` y `analyzeCapabilities` por
 * separado, duplicando lexer, parser y contención de rutas.
 */
export function analyzePermission(input: PermissionRiskInput): {
  recommendation: PermissionRecommendation;
  analysis: CapabilityAnalysis;
} {
  const result = analyzePermissionResult(input);
  return {
    recommendation: mapRecommendation(result),
    analysis: {
      capabilities: result.capabilities,
      reasons: result.reasons,
      reasonCodes: result.reasonCodes,
      recommendationCode: result.recommendation.code,
      recommendationParams: result.recommendation.params,
      findings: result.findings,
      objectives: result.objectives,
      risk: result.risk,
      verdict: result.verdict,
      selection: result.selection,
    },
  };
}

function analyzePermissionResult(input: PermissionRiskInput): AnalysisResult {
  return analyze({
    action: input.action,
    command: input.command,
    resources: input.resources,
    // Los patrones de «Siempre» no son objetivos del comando: se pasan aparte
    // para que nunca generen `unknown` ni capacidades.
    patterns: input.savePatterns,
    workspaceRoot: input.workspaceRoot || ".",
    safeRoots: input.safeRoots || [],
    toolchainRoots: input.toolchainRoots || [],
    projectScripts: input.projectScripts || {},
    projectScriptsKnown: input.projectScriptsKnown === true,
    cwd: input.cwd,
    platform: input.platform,
    dialect: input.dialect,
    shell: input.shell,
  });
}

/**
 * Solo se recomienda «Siempre» si la recomendación base es segura y OpenCode
 * entregó patrones explícitos, completos y revisables. Sin ellos, la decisión
 * se degrada a «una vez».
 */
export function applySavePatternPolicy(
  recommendation: PermissionRecommendation,
  input: Pick<PermissionRiskInput, "hasExplicitSavePatterns" | "savePatternsSafe">,
): PermissionRecommendation {
  if (recommendation.decision !== "always") return recommendation;
  if (!input.hasExplicitSavePatterns) {
    return {
      ...recommendation,
      decision: "once",
      risk: "medio",
      reason: t("permission.reason.no_always_patterns"),
      code: "command.review",
      params: { detail: t("permission.reason.no_always_patterns") },
      signals: [...recommendation.signals, t("permission.signal.no_explicit_patterns")],
      signalCodes: [...(recommendation.signalCodes || []), "command.review"],
    };
  }
  if (!input.savePatternsSafe) {
    return {
      ...recommendation,
      decision: "once",
      risk: "medio",
      reason: t("permission.reason.unverifiable_always_patterns"),
      code: "command.review",
      params: { detail: t("permission.reason.unverifiable_always_patterns") },
      signals: [...recommendation.signals, t("permission.signal.unverifiable_patterns")],
      signalCodes: [...(recommendation.signalCodes || []), "command.review"],
    };
  }
  return recommendation;
}
