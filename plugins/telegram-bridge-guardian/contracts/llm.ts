/*
 * Contrato de evaluación del LLM.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El dominio solo necesita esta forma; no importa el cliente de OpenCode Go.
 */
export type SafetyVerdict = "approve" | "deny" | "ambiguous";

export type SafetyAssessment = {
  decision: SafetyVerdict;
  confidence: number;
  capabilities: string[];
  commandHash: string;
  reason: string;
};
