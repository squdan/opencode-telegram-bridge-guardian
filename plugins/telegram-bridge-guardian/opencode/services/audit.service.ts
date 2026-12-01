/*
 * Registro de auditoría en memoria de decisiones sensibles.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El audit normal está limitado a la última solicitud: se vacía cuando empieza
 * una nueva. Los cambios de política (/autoaprobar) se guardan aparte y no se
 * mezclan con las decisiones de la solicitud.
 *
 * No se guardan secretos ni el comando completo, solo metadatos suficientes
 * para reconstruir la decisión.
 */
import { randomBytes } from "node:crypto";
import { formatDateTime, t } from "../../shared/i18n/index";
import { localizeAnalysisReason } from "../../shared/analysis-reasons";
import { capabilityLabels } from "../../shared/capability-labels";
import type { DecisionRecord } from "./decision-record";

export type AuditEntryKind =
  | "auto-approved"
  | "auto-denied"
  | "manual-approved"
  | "manual-rejected"
  | "manual";

export type AuditPolicyKind = "policy-change" | "policy-reset";

export type AuditEntry = DecisionRecord & {
  /** Identificador corto y estable para callback_data. */
  id: string;
  at: number;
  kind: AuditEntryKind;
  recommendation?: string;
  /** Resumen redactado y truncado; nunca el comando completo. */
  summary?: string;
  llm?: string;
  llmCapabilities?: string[];
};

export type AuditPolicyEntry = {
  at: number;
  kind: AuditPolicyKind;
  reason?: string;
};

const MAX_ENTRIES = 200;
const MAX_POLICY_ENTRIES = 50;
export function createAuditLog(now: () => number = Date.now) {
  const entries: AuditEntry[] = [];
  const policyEntries: AuditPolicyEntry[] = [];

  function record(
    entry: Omit<AuditEntry, "at" | "id"> & { at?: number; id?: string },
  ): AuditEntry {
    const stored: AuditEntry = {
      ...entry,
      id: entry.id || randomBytes(8).toString("hex"),
      at: entry.at ?? now(),
    };
    entries.push(stored);
    if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
    return stored;
  }

  function recordPolicy(entry: Omit<AuditPolicyEntry, "at"> & { at?: number }): void {
    policyEntries.push({ ...entry, at: entry.at ?? now() });
    if (policyEntries.length > MAX_POLICY_ENTRIES)
      policyEntries.splice(0, policyEntries.length - MAX_POLICY_ENTRIES);
  }

  function list(limit = 20): AuditEntry[] {
    const count = Math.max(1, Math.min(MAX_ENTRIES, Math.floor(limit) || 20));
    return entries.slice(-count).reverse();
  }

  /** Decisiones de la solicitud actual de una sesión, de más reciente a más antigua. */
  function listBySession(sessionID: string, limit = 20): AuditEntry[] {
    const count = Math.max(1, Math.min(MAX_ENTRIES, Math.floor(limit) || 20));
    return entries
      .filter((entry) => entry.sessionID === sessionID)
      .slice(-count)
      .reverse();
  }

  function get(id: string): AuditEntry | null {
    return entries.find((entry) => entry.id === id) || null;
  }

  function listPolicy(limit = 20): AuditPolicyEntry[] {
    const count = Math.max(1, Math.min(MAX_POLICY_ENTRIES, Math.floor(limit) || 20));
    return policyEntries.slice(-count).reverse();
  }

  /** Vacía el audit de la solicitud; no toca el historial de políticas. */
  function clear(): void {
    entries.length = 0;
  }

  /** Vacía solo las decisiones de una sesión; conserva el resto. */
  function clearSession(sessionID: string): void {
    for (let index = entries.length - 1; index >= 0; index--) {
      if (entries[index]!.sessionID === sessionID) entries.splice(index, 1);
    }
  }

  /** Vacía la solicitud y el historial de políticas. Se usa al parar el plugin. */
  function clearAll(): void {
    entries.length = 0;
    policyEntries.length = 0;
  }

  function formatEntry(entry: AuditEntry): string {
    const time = new Date(entry.at).toISOString().replace("T", " ").slice(0, 19);
    return [
      `• ${time} · ${entry.kind}`,
      entry.sessionID ? t("audit.field.session", { value: entry.sessionID }) : "",
      entry.requestID ? t("audit.field.request", { value: entry.requestID }) : "",
      entry.action ? t("audit.field.action", { value: entry.action }) : "",
      entry.commandHash ? t("audit.field.hash", { value: entry.commandHash.slice(0, 12) }) : "",
      entry.capabilities?.length
        ? t("audit.field.caps", { value: capabilityLabels(entry.capabilities).join(", ") })
        : "",
      entry.localDecision
        ? t("audit.field.local", { value: entry.localDecision })
        : entry.recommendation
          ? t("audit.field.local", { value: entry.recommendation })
          : "",
      entry.localReason
        ? t("audit.field.local_reason", {
            value: localizeAnalysisReason({
              code: entry.localReasonCode,
              params: entry.localReasonParams,
              fallback: entry.localReason,
            }),
          })
        : "",
      entry.llmDecision
        ? t("audit.field.llm", { value: entry.llmDecision })
        : entry.llm
          ? t("audit.field.llm", { value: entry.llm })
          : "",
      entry.llmReason ? t("audit.field.llm_reason", { value: entry.llmReason }) : "",
      entry.reason ? t("audit.field.reason", { value: entry.reason }) : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }

  function format(limit = 20): string {
    const items = list(limit);
    if (!items.length) return t("audit.empty");
    return `${t("audit.count", { count: items.length })}\n\n${items
      .map((entry) => formatEntry(entry))
      .join("\n")}`;
  }

  function formatPolicy(limit = 20): string {
    const items = listPolicy(limit);
    if (!items.length) return t("audit.policy_empty");
    return `${t("audit.policy_count", { count: items.length })}\n\n${items
      .map((entry) => {
        const kind = t(`audit.policy_kind.${entry.kind}` as Parameters<typeof t>[0]);
        return `• ${formatDateTime(entry.at)} · ${kind}${entry.reason ? ` · ${entry.reason}` : ""}`;
      })
      .join("\n")}`;
  }

  return {
    record,
    recordPolicy,
    get,
    list,
    listBySession,
    listPolicy,
    clear,
    clearSession,
    clearAll,
    format,
    formatPolicy,
  };
}

export type AuditLog = ReturnType<typeof createAuditLog>;
