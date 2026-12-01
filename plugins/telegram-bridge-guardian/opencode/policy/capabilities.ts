/*
 * Adaptador de capacidades para OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El cálculo real vive en `command-analysis/`. Este módulo expone la forma que
 * ya consumen la autoaprobación y la tarjeta, y conserva la lista de
 * capacidades que nunca deben autoaprobarse.
 */
import {
  analyze,
  type AnalysisSelection,
  type Capability,
  type Finding,
  type Objective,
  type ReasonCode,
  type ReasonParams,
  type RiskLevel,
} from "../../command-analysis/index.ts";
import { neverAutoApproveCapabilities } from "./capability-registry";

export type { Capability } from "../../command-analysis/index.ts";

export type CapabilityAnalysis = {
  capabilities: Capability[];
  reasons: string[];
  reasonCodes?: ReasonCode[];
  recommendationCode?: ReasonCode;
  recommendationParams?: ReasonParams;
  findings?: Finding[];
  objectives?: Objective[];
  risk?: RiskLevel;
  verdict?: "allow" | "review" | "deny";
  selection?: AnalysisSelection;
};

export type CapabilityInput = {
  action: string;
  command: string;
  resources: string[];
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
  // Patrones de «Siempre»; nunca son objetivos del comando.
  patterns?: string[];
};

export function analyzeCapabilities(input: CapabilityInput): CapabilityAnalysis {
  const result = analyze({
    action: input.action,
    command: input.command,
    resources: input.resources,
    patterns: input.patterns,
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
  return {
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
  };
}

/** Capacidades que nunca deben autoaprobarse, ni siquiera con política explícita. */
export const NEVER_AUTO_APPROVE: ReadonlySet<Capability> = new Set<Capability>(
  neverAutoApproveCapabilities(),
);
