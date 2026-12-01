/*
 * Campos comunes de una decisión de permiso.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La auditoría de la solicitud, la auditoría de decisiones y el informe
 * comparten estos metadatos. Cada vista añade su propio contexto y retención.
 */

export type DecisionRecord = {
  sessionID: string;
  requestID?: string;
  action?: string;
  commandHash?: string;
  capabilities?: string[];
  localDecision?: string;
  localReason?: string;
  localReasonCode?: string;
  localReasonParams?: Record<string, string>;
  llmDecision?: string;
  llmReason?: string;
  llmConfidence?: number;
  llmModel?: string;
  reason?: string;
};
