/*
 * Formato de la recomendación determinista de permisos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { t, type I18nKey } from "../../shared/i18n/index";
import { localizeAnalysisReason } from "../../shared/analysis-reasons";
import type { PermissionRecommendation } from "../policy/permission-risk";

function decisionLabel(decision: PermissionRecommendation["decision"]): string {
  return decision === "deny"
    ? t("permission.recommendation.deny")
    : decision === "always"
      ? t("permission.recommendation.always")
      : t("permission.recommendation.once");
}

function riskKey(risk: string): I18nKey {
  switch ((risk || "").trim().toLowerCase()) {
    case "bajo":
    case "low":
      return "permission.risk.low";
    case "medio":
    case "medium":
      return "permission.risk.medium";
    case "alto":
    case "high":
      return "permission.risk.high";
    case "crítico":
    case "critico":
    case "critical":
      return "permission.risk.critical";
    default:
      return "permission.risk.unknown";
  }
}

export function formatPermissionRecommendation(recommendation: PermissionRecommendation): string {
  const signals = recommendation.signals.map((signal, index) =>
    localizeAnalysisReason({
      code: recommendation.signalCodes?.[index],
      fallback: signal,
    }),
  );
  return [
    "",
    t("permission.local_decision", {
      decision: decisionLabel(recommendation.decision),
      risk: t(riskKey(recommendation.risk)),
    }),
    t("permission.local_reason", {
      reason: localizeAnalysisReason({
        code: recommendation.code,
        params: recommendation.params,
        fallback: recommendation.reason,
      }),
    }),
    signals.length
      ? t("permission.signals", { signals: signals.join(", ") })
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}
