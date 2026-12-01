/*
 * Auditoría de decisiones por sesión.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El audit global se vacía al empezar una nueva solicitud. Este registro es
 * independiente y conserva, por sesión, un resumen acotado de las decisiones
 * tomadas desde Telegram para alimentar el panel y su vista de auditoría.
 *
 * Nunca guarda el comando completo: solo un resumen redactado y metadatos
 * suficientes para reconstruir la decisión.
 */
import { randomBytes } from "node:crypto";
import type { DecisionRecord } from "./decision-record";

export type DecisionAuditKind = "auto-approved" | "manual-approved" | "manual-rejected";

export type DecisionAuditEntry = DecisionRecord & {
  /** Identificador corto y estable para callback_data. */
  id: string;
  at: number;
  kind: DecisionAuditKind;
  intent: string;
  /** Resumen redactado y truncado; nunca el comando completo. */
  summary?: string;
  risk?: string;
  autoReason?: string;
  blockedCapabilities?: string[];
};

export type DecisionAuditCounts = {
  manualApproved: number;
  autoApproved: number;
  manualRejected: number;
};

const MAX_PER_SESSION = 50;
const MAX_TOTAL = 500;

export function createDecisionAudit(now: () => number = Date.now) {
  const entries: DecisionAuditEntry[] = [];

  function makeID(): string {
    for (let attempt = 0; attempt < 5; attempt++) {
      const id = randomBytes(8).toString("hex");
      if (!entries.some((entry) => entry.id === id)) return id;
    }
    return `${Date.now().toString(16)}${randomBytes(2).toString("hex")}`
      .slice(-16)
      .padStart(16, "0");
  }

  function trim(): void {
    if (entries.length > MAX_TOTAL) {
      entries.splice(0, entries.length - MAX_TOTAL);
    }
    const bySession = new Map<string, DecisionAuditEntry[]>();
    for (const entry of entries) {
      const list = bySession.get(entry.sessionID) || [];
      list.push(entry);
      bySession.set(entry.sessionID, list);
    }
    for (const [, list] of bySession) {
      if (list.length <= MAX_PER_SESSION) continue;
      const remove = new Set(list.slice(0, list.length - MAX_PER_SESSION).map((entry) => entry.id));
      for (let index = entries.length - 1; index >= 0; index--) {
        if (remove.has(entries[index]!.id)) entries.splice(index, 1);
      }
    }
  }

  function record(
    entry: Omit<DecisionAuditEntry, "id" | "at"> & { at?: number },
  ): DecisionAuditEntry {
    const existing = entries.find(
      (item) =>
        item.sessionID === entry.sessionID &&
        item.requestID === entry.requestID &&
        item.kind === entry.kind,
    );
    if (existing) return existing;
    const stored: DecisionAuditEntry = {
      ...entry,
      id: makeID(),
      at: entry.at ?? now(),
    };
    entries.push(stored);
    trim();
    return stored;
  }

  function get(id: string): DecisionAuditEntry | null {
    return entries.find((entry) => entry.id === id) || null;
  }

  function listBySession(sessionID: string, limit = 20): DecisionAuditEntry[] {
    const count = Math.max(1, Math.min(MAX_PER_SESSION, Math.floor(limit) || 20));
    return entries
      .filter((entry) => entry.sessionID === sessionID)
      .slice(-count)
      .reverse();
  }

  function counts(sessionID: string): DecisionAuditCounts {
    const result: DecisionAuditCounts = {
      manualApproved: 0,
      autoApproved: 0,
      manualRejected: 0,
    };
    for (const entry of entries) {
      if (entry.sessionID !== sessionID) continue;
      if (entry.kind === "manual-approved") result.manualApproved += 1;
      else if (entry.kind === "auto-approved") result.autoApproved += 1;
      else result.manualRejected += 1;
    }
    return result;
  }

  function clearSession(sessionID: string): void {
    for (let index = entries.length - 1; index >= 0; index--) {
      if (entries[index]!.sessionID === sessionID) entries.splice(index, 1);
    }
  }

  function clearAll(): void {
    entries.length = 0;
  }

  function prune(maxAgeMs: number): void {
    const cutoff = now() - Math.max(0, maxAgeMs);
    for (let index = entries.length - 1; index >= 0; index--) {
      if (entries[index]!.at < cutoff) entries.splice(index, 1);
    }
  }

  return { record, get, listBySession, counts, clearSession, clearAll, prune };
}

export type DecisionAuditLog = ReturnType<typeof createDecisionAudit>;
