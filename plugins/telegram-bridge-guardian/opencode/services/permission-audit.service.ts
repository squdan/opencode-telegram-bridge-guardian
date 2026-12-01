/*
 * Registro de auditoría de decisiones de permiso.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Separa del orquestador de permisos la construcción del resumen redactado y
 * la escritura en el historial de decisiones. Nunca guarda el comando completo.
 */
import { t } from "../../shared/i18n/index";
import { oneLine } from "../../shared/presentation-text";
import { redactSecrets } from "../../shared/redaction";
import type { PluginServices } from "../../kernel/plugin-services";
import type {
  PendingPermission,
  PendingPermissionDetail,
} from "../types";

export type PermissionAuditKind =
  | "auto-approved"
  | "manual-approved"
  | "manual-rejected";

export function createPermissionAudit(services: PluginServices) {
  function summary(detail: PendingPermissionDetail): string {
    return oneLine(
      redactSecrets(detail.command || detail.baseSummary || detail.intent || ""),
      400,
    );
  }

  function record(
    kind: PermissionAuditKind,
    pending: PendingPermission,
    detail: PendingPermissionDetail,
    llmModel?: string,
  ): string {
    return (
      services.decisionAudit?.record?.({
        kind,
        sessionID: pending.sessionID,
        requestID: detail.requestID,
        action: detail.action || t("permission.action"),
        intent: detail.intent || t("permission.intent.tests"),
        summary: summary(detail),
        commandHash: detail.commandHash,
        risk: detail.recommendation.risk,
        capabilities: detail.capabilities,
        localDecision: `${detail.recommendation.decision}/${detail.recommendation.risk}`,
        localReason: detail.recommendation.reason,
        localReasonCode: detail.recommendation.code,
        localReasonParams: detail.recommendation.params,
        llmDecision: detail.llmDecision,
        llmReason: detail.llmReason,
        llmConfidence: detail.llmConfidence,
        llmModel: llmModel || detail.llmModel,
        autoReason: detail.autoReason,
        blockedCapabilities: detail.blockedCapabilities,
      })?.id || ""
    );
  }

  return { summary, record };
}

export type PermissionAudit = ReturnType<typeof createPermissionAudit>;
