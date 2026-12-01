/*
 * Modelo del análisis genérico de comandos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Este módulo no conoce OpenCode, Telegram ni ningún transporte. Describe qué
 * puede hacer una línea de comandos y por qué, para que cualquier adaptador
 * decida después si la permite, la revisa o la deniega.
 */

import type { Capability, CapabilityRisk } from "../shared/capabilities";
import type { ReasonCode, ReasonParams } from "./analysis/reason-codes";

export type { ReasonCode, ReasonParams } from "./analysis/reason-codes";

export {
  CAPABILITY_DESCRIPTORS,
  capabilityDescriptor,
  isCapability,
  isStructuralCapability,
} from "../shared/capabilities";
export type { Capability } from "../shared/capabilities";

export type RiskLevel = CapabilityRisk;


export type Verdict = "allow" | "review" | "deny";

export type TargetKind =
  | "file"
  | "toolchain"
  | "url"
  | "registry"
  | "stream"
  | "command"
  | "environment";

export type Finding = {
  capability: Capability;
  severity: RiskLevel;
  reason: string;
  /** Código estable del motivo; la presentación lo traduce sin mirar el texto. */
  code: ReasonCode;
  /** Parámetros del código (objetivo, detalle...). */
  params?: ReasonParams;
  /** Objetivo concreto del hallazgo (ruta, URL, comando, script...). */
  target?: string;
  targetKind?: TargetKind;
  /** Solo para rutas de búsqueda: si están declaradas como toolchain. */
  trusted?: boolean;
};

export type ObjectiveKind =
  | "navigate"
  | "read"
  | "write"
  | "delete"
  | "execute"
  | "tests"
  | "build"
  | "network"
  | "install"
  | "toolchain"
  | "config";

export type Objective = {
  kind: ObjectiveKind;
  summary: string;
  targets: string[];
};

export type AnalysisLimits = {
  maxDepth: number;
  maxTokens: number;
};

export const DEFAULT_LIMITS: AnalysisLimits = {
  // Un anidamiento real de más de 5 shells/intérpretes es ambiguo por diseño.
  maxDepth: 5,
  maxTokens: 8000,
};

export type Platform = string;

export type DialectId = string;

export type AnalysisRequest = {
  /** Dialecto explícito; por ahora POSIX, PowerShell y cmd. */
  dialect?: DialectId;
  /** Pista del shell que ejecutará el comando (bash, pwsh, cmd...). */
  shell?: string;
  /** Acción declarada por el cliente (shell, read, edit, webfetch...). */
  action?: string;
  /** Texto completo del comando, sin redactar. */
  command?: string;
  /** Rutas u objetivos que la herramienta toca de verdad. */
  resources?: string[];
  /**
   * Patrones de «Siempre» propuestos por el cliente. NUNCA son objetivos del
   * comando: no generan capacidades ni `unknown`.
   */
  patterns?: string[];
  workspaceRoot: string;
  /** Rutas adicionales de datos/confianza. */
  safeRoots?: readonly string[];
  /** Rutas de toolchains de confianza (binarios), separadas de safeRoots. */
  toolchainRoots?: readonly string[];
  /**
   * Scripts declarados por el proyecto (`package.json`). Permiten analizar el
   * cuerpo real de `npm run <script>` en lugar de confiar solo en su nombre.
   */
  projectScripts?: Readonly<Record<string, string>>;
  /** Si es true, un script ausente del mapa no se adivina por su nombre. */
  projectScriptsKnown?: boolean;
  cwd?: string;
  platform?: Platform;
  limits?: Partial<AnalysisLimits>;
  /** Entorno efectivo para expandir variables de ruta; por defecto `process.env`. */
  env?: Readonly<Record<string, string | undefined>>;
  /** Home efectivo para expandir `~`; por defecto el del proceso. */
  home?: string;
};

export type SelectionCandidate = {
  id: string;
  score: number;
  reason?: string;
};

export type AnalysisSelection = {
  platform: Platform;
  platformScore: number;
  dialect: DialectId;
  dialectScore: number;
  candidates: SelectionCandidate[];
  ambiguous: boolean;
  /** 1 si no quedan regiones sin interpretar; 0 si el parser dejó alguna. */
  coverage: number;
  reason: string;
};

export type AnalysisResult = {
  capabilities: Capability[];
  findings: Finding[];
  objectives: Objective[];
  risk: RiskLevel;
  verdict: Verdict;
  recommendation: {
    decision: Verdict;
    reason: string;
    signals: string[];
    /** Códigos paralelos a `signals`. */
    signalCodes: ReasonCode[];
    /** Código estable del motivo principal. */
    code: ReasonCode;
    params?: ReasonParams;
  };
  /** Motivos agregados y deduplicados, en orden de aparición. */
  reasons: string[];
  /** Códigos paralelos a `reasons`. */
  reasonCodes: ReasonCode[];
  /** Regiones que no se pudieron interpretar; siempre implican `unknown`. */
  unparsed: string[];
  dialect: DialectId;
  dialects: DialectId[];
  platform: Platform;
  cwd: string;
  selection: AnalysisSelection;
};

export const RISK_ORDER: Record<RiskLevel, number> = {
  bajo: 0,
  medio: 1,
  alto: 2,
  crítico: 3,
};

export function maxRisk(left: RiskLevel, right: RiskLevel): RiskLevel {
  return RISK_ORDER[right] > RISK_ORDER[left] ? right : left;
}
