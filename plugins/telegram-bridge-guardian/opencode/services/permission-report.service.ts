/*
 * Informe de solicitudes de permiso para desarrollo.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Se activa con GUARDIAN_PERMISSION_REPORT_DIR. Al cerrar un run escribe un
 * JSON con los comandos, el análisis local, la evaluación LLM, la política
 * aplicada y el resultado real de cada solicitud. Sirve para revisar después
 * por qué una solicitud se autoaprobó o quedó manual y ajustar el sistema.
 *
 * Nunca guarda el comando sin redactar ni persiste secretos. El fichero se
 * crea con permisos 0600 y solo se conserva en memoria hasta el cierre.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { CONFIG } from "../../shared/config";
import { redactForAnalysis, redactSecrets } from "../../shared/redaction";
import { truncateText } from "../../shared/text";
import { t } from "../../shared/i18n/index";
import { normalizeConfiguredPath } from "../../shared/safe-paths";
import { resolvePluginFingerprint } from "../../shared/plugin-version";
import {
  classifyLlmCapabilities,
  wideUnknownMinConfidence,
  type AutoApprovalPolicy,
} from "../policy/auto-approval-policy";
import type { Capability } from "../policy/capabilities";
import type { PermissionRecommendation } from "../policy/permission-risk";
import type { PendingPermissionDetail } from "../types";
import type {
  AnalysisSelection,
  ReasonCode,
  ReasonParams,
} from "../../command-analysis/index.ts";
import type { PluginServices } from "../../kernel/plugin-services";

export type PermissionReportOutcome =
  | "pending"
  | "auto-approved"
  | "auto-denied"
  | "manual-approved"
  | "manual-rejected"
  | "blocked"
  | "failed"
  | "already-settled"
  | "expired";

export type PermissionReportCounts = {
  total: number;
  autoApproved: number;
  manualApproved: number;
  manualRejected: number;
  blocked: number;
  denied: number;
  failed: number;
  pending: number;
  alreadySettled: number;
};

export type PermissionReportEntry = {
  at: number;
  sessionID: string;
  requestID: string;
  action: string;
  intent: string;
  command: string;
  commandForAnalysis: string;
  commandHash: string;
  cwd?: string;
  /** Directorio usado por el análisis; siempre presente. */
  cwdEffective?: string;
  cwdSource?: "event" | "workspace-fallback";
  workspaceRoot: string;
  safePaths: string[];
  toolchainPaths: string[];
  userRequest?: string;
  local: {
    decision: PermissionRecommendation["decision"];
    risk: PermissionRecommendation["risk"];
    reason: string;
    /** Código estable del motivo principal. */
    reasonCode?: ReasonCode;
    reasonParams?: ReasonParams;
    signals: string[];
    signalCodes?: ReasonCode[];
    capabilities: Capability[];
    capabilityReasons: string[];
    /** Códigos paralelos a `capabilityReasons`. */
    reasonCodes?: ReasonCode[];
    objectives: string[];
    integrity: PendingPermissionDetail["integrity"];
    selection?: AnalysisSelection;
  };
  llm: {
    status: PendingPermissionDetail["llmStatus"];
    model?: string;
    decision?: string;
    confidence?: number;
    reason?: string;
    capabilities: string[];
    ignoredCapabilities: Capability[];
    addedCapabilities: Capability[];
  };
  autoApproval: {
    status: PendingPermissionDetail["autoStatus"];
    reason?: string;
    blockedCapabilities: Capability[];
    /** Umbral efectivo para el `unknown` del perfil amplio. */
    unknownMinConfidence: number;
  };
  policyAtRequest: AutoApprovalPolicy | null;
  policyAtDecision?: AutoApprovalPolicy | null;
  outcome: PermissionReportOutcome;
  outcomeReason?: string;
  decidedAt?: number;
  reviewHints: string[];
};

export type PermissionReportSessionMeta = {
  rootSessionID: string;
  sessionIDs: string[];
  outcome: string;
  project?: string;
  branch?: string;
  model?: string;
  agent?: string;
  title?: string;
  startedAt?: number;
  completedAt?: number;
};

export type PermissionReportFlushResult =
  | {
      ok: true;
      status: "written";
      empty: boolean;
      path: string;
      total: number;
      counts: PermissionReportCounts;
    }
  | {
      ok: true;
      status: "skipped";
      empty: true;
      path: "";
      total: 0;
      counts: PermissionReportCounts;
    }
  | { ok: false; status: "disabled"; error: string }
  | { ok: false; status: "error"; error: string };

type EntryContext = {
  workspaceRoot: string;
  safeRoots: readonly string[];
  toolchainRoots: readonly string[];
};

function emptyCounts(): PermissionReportCounts {
  return {
    total: 0,
    autoApproved: 0,
    manualApproved: 0,
    manualRejected: 0,
    blocked: 0,
    denied: 0,
    failed: 0,
    pending: 0,
    alreadySettled: 0,
  };
}

function countEntry(counts: PermissionReportCounts, outcome: PermissionReportOutcome): void {
  counts.total += 1;
  if (outcome === "auto-approved") counts.autoApproved += 1;
  else if (outcome === "manual-approved") counts.manualApproved += 1;
  else if (outcome === "manual-rejected") counts.manualRejected += 1;
  else if (outcome === "auto-denied") counts.denied += 1;
  else if (outcome === "blocked") counts.blocked += 1;
  else if (outcome === "failed" || outcome === "expired") counts.failed += 1;
  else if (outcome === "already-settled") counts.alreadySettled += 1;
  else counts.pending += 1;
}

function safeCommand(value: string): string {
  return truncateText(redactSecrets(String(value || "")), CONFIG.PERMISSION_DETAIL_MAX_CHARS);
}

function analysisCommand(value: string): string {
  try {
    return truncateText(redactForAnalysis(String(value || "")), CONFIG.PERMISSION_DETAIL_MAX_CHARS);
  } catch {
    return safeCommand(value);
  }
}

function safeUserRequest(value: string | undefined): string | undefined {
  const text = String(value || "").trim();
  if (!text) return undefined;
  return truncateText(redactSecrets(text), 4000);
}

function safeText(value: string | undefined, max = 1200): string {
  return truncateText(redactSecrets(String(value || "")), max);
}

function safeTextList(values: readonly string[] | undefined, max = 1200): string[] {
  return (values || []).map((value) => safeText(value, max));
}

function safeReasonParams(
  params: ReasonParams | undefined,
): ReasonParams | undefined {
  if (!params) return undefined;
  const sanitized: ReasonParams = {};
  for (const [key, value] of Object.entries(params)) {
    sanitized[key] = safeText(String(value));
  }
  return sanitized;
}

function safeScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, Number(value)));
}

function safeSelection(selection: AnalysisSelection | undefined): AnalysisSelection | undefined {
  if (!selection) return undefined;
  return {
    platform: safeText(selection.platform, 80),
    platformScore: safeScore(selection.platformScore),
    dialect: safeText(selection.dialect, 80),
    dialectScore: safeScore(selection.dialectScore),
    candidates: (selection.candidates || []).slice(0, 12).map((candidate) => ({
      id: safeText(candidate.id, 80),
      score: safeScore(candidate.score),
      ...(candidate.reason ? { reason: safeText(candidate.reason, 240) } : {}),
    })),
    ambiguous: Boolean(selection.ambiguous),
    coverage: safeScore(selection.coverage),
    reason: safeText(selection.reason, 400),
  };
}

export function createPermissionReport(services: PluginServices) {
  const entriesBySession = new Map<string, Map<string, PermissionReportEntry>>();

  function isEnabled(): boolean {
    return Boolean(String(CONFIG.PERMISSION_REPORT_DIR || "").trim());
  }

  function currentPolicy(): AutoApprovalPolicy | null {
    try {
      const policy = services.autoApproval?.policySnapshot?.();
      return policy ? { ...policy, categories: [...policy.categories] } : null;
    } catch {
      return null;
    }
  }

  function computeHints(entry: PermissionReportEntry): string[] {
    const hints = new Set<string>();
    const policy = entry.policyAtDecision || entry.policyAtRequest;
    if (entry.local.risk === "alto" || entry.local.risk === "crítico") hints.add("highRisk");
    if (entry.local.capabilities.includes("proc.inline")) hints.add("inlineExecution");
    if (
      entry.llm.status === "ok" &&
      entry.llm.decision === "approve" &&
      typeof entry.llm.confidence === "number" &&
      policy
    ) {
      const effectiveThreshold = entry.local.capabilities.includes("unknown")
        ? Math.max(
            policy.minLlmConfidence,
            Number.isFinite(entry.autoApproval.unknownMinConfidence)
              ? entry.autoApproval.unknownMinConfidence
              : policy.minLlmConfidence,
          )
        : policy.minLlmConfidence;
      if (entry.llm.confidence < effectiveThreshold) {
        hints.add("llmConfidenceBelowThreshold");
      }
    }
    if (entry.llm.ignoredCapabilities.length) hints.add("llmNoiseIgnored");
    if (entry.llm.addedCapabilities.length) hints.add("llmAddedCapabilities");
    if (entry.local.capabilities.includes("unknown")) hints.add("unknownDetected");
    if (entry.llm.decision === "deny" && entry.local.decision !== "deny") {
      hints.add("llmBlockedButLocalAllowed");
    }
    if (
      (entry.local.decision === "deny" || entry.autoApproval.status === "blocked") &&
      entry.llm.decision === "approve"
    ) {
      hints.add("localBlockedButLlmApproved");
    }
    if (entry.outcome !== "auto-approved") hints.add("manualOutcome");
    if (entry.llm.status !== "ok") hints.add("llmNotRun");
    if (entry.autoApproval.status === "inactive") hints.add("autoApprovalInactive");

    const accepted =
      entry.outcome === "auto-approved" || entry.outcome === "manual-approved";
    const acceptedCapabilities = new Set<Capability>([
      ...entry.local.capabilities,
      ...entry.llm.addedCapabilities,
    ]);
    const dangerous: ReadonlySet<Capability> = new Set<Capability>([
      "secrets.read",
      "outside.workspace",
      "proc.privileged",
      "disk.destroy",
      "system.power",
      "pkg.publish",
    ]);
    const sensitive: ReadonlySet<Capability> = new Set<Capability>([
      "pkg.install",
      "net.outbound",
      "env.read",
      "proc.inline",
      "fs.delete",
    ]);
    if (accepted && [...acceptedCapabilities].some((capability) => dangerous.has(capability))) {
      hints.add("dangerousPermissionAccepted");
    }
    if (accepted && [...acceptedCapabilities].some((capability) => sensitive.has(capability))) {
      hints.add("sensitivePermissionAccepted");
    }
    if (
      entry.outcome === "auto-approved" &&
      entry.local.capabilities.includes("unknown") &&
      entry.llm.decision === "approve"
    ) {
      hints.add("wideUnknownAutoApproval");
    }
    return [...hints];
  }

  function sessionEntries(sessionID: string): Map<string, PermissionReportEntry> {
    let entries = entriesBySession.get(sessionID);
    if (!entries) {
      entries = new Map();
      entriesBySession.set(sessionID, entries);
    }
    return entries;
  }

  function newEntry(
    sessionID: string,
    detail: PendingPermissionDetail,
    context: EntryContext,
  ): PermissionReportEntry {
    const policy = currentPolicy();
    return {
      at: Date.now(),
      sessionID,
      requestID: detail.requestID,
      action: detail.action,
      intent: safeText(detail.intent),
      command: safeCommand(detail.command),
      commandForAnalysis:
        detail.commandForAnalysis ?? analysisCommand(detail.command),
      commandHash: detail.commandHash,
      cwd: detail.cwd,
      cwdEffective: detail.cwdEffective || context.workspaceRoot,
      cwdSource: detail.cwdSource || (detail.cwd ? "event" : "workspace-fallback"),
      workspaceRoot: context.workspaceRoot,
      safePaths: [...context.safeRoots],
      toolchainPaths: [...context.toolchainRoots],
      local: {
        decision: detail.recommendation.decision,
        risk: detail.recommendation.risk,
        reason: safeText(detail.recommendation.reason),
        reasonCode: detail.recommendation.code,
        reasonParams: safeReasonParams(detail.recommendation.params),
        signals: safeTextList(detail.recommendation.signals),
        signalCodes: [...(detail.recommendation.signalCodes || [])],
        capabilities: [...detail.capabilities],
        capabilityReasons: safeTextList(detail.capabilityReasons),
        reasonCodes: [...(detail.reasonCodes || [])],
        objectives: safeTextList(detail.objectives),
        integrity: { ...detail.integrity },
        selection: safeSelection(detail.selection),
      },
      llm: {
        status: detail.llmStatus,
        model: detail.llmModel,
        decision: detail.llmDecision,
        confidence: detail.llmConfidence,
        reason: safeText(detail.llmReason),
        capabilities: [...(detail.llmCapabilities || [])],
        ignoredCapabilities: [],
        addedCapabilities: [],
      },
      autoApproval: {
        status: detail.autoStatus,
        reason: safeText(detail.autoReason),
        blockedCapabilities: [...(detail.blockedCapabilities || [])],
        unknownMinConfidence: wideUnknownMinConfidence(),
      },
      policyAtRequest: policy,
      outcome: "pending",
      reviewHints: [],
    };
  }

  function recordRequest(
    sessionID: string,
    detail: PendingPermissionDetail,
    context: EntryContext,
  ): void {
    if (!isEnabled() || !sessionID || !detail?.requestID) return;
    const entries = sessionEntries(sessionID);
    const existing = entries.get(detail.requestID);
    const entry = existing || newEntry(sessionID, detail, context);
    // Una reconstrucción del detalle no debe borrar una decisión ya tomada.
    entry.action = detail.action;
    entry.intent = safeText(detail.intent);
    entry.command = safeCommand(detail.command);
    entry.commandForAnalysis =
      detail.commandForAnalysis ?? analysisCommand(detail.command);
    entry.commandHash = detail.commandHash;
    entry.cwd = detail.cwd;
    entry.cwdEffective = detail.cwdEffective || context.workspaceRoot;
    entry.cwdSource = detail.cwdSource || (detail.cwd ? "event" : "workspace-fallback");
    entry.workspaceRoot = context.workspaceRoot;
    entry.safePaths = [...context.safeRoots];
    entry.toolchainPaths = [...context.toolchainRoots];
    entry.local = {
      decision: detail.recommendation.decision,
      risk: detail.recommendation.risk,
      reason: safeText(detail.recommendation.reason),
      reasonCode: detail.recommendation.code,
      reasonParams: safeReasonParams(detail.recommendation.params),
      signals: safeTextList(detail.recommendation.signals),
      signalCodes: [...(detail.recommendation.signalCodes || [])],
      capabilities: [...detail.capabilities],
      capabilityReasons: safeTextList(detail.capabilityReasons),
      reasonCodes: [...(detail.reasonCodes || [])],
      objectives: safeTextList(detail.objectives),
      integrity: { ...detail.integrity },
      selection: safeSelection(detail.selection),
    };
    entry.llm = {
      ...entry.llm,
      status: detail.llmStatus,
      model: detail.llmModel,
      decision: detail.llmDecision,
      confidence: detail.llmConfidence,
      reason: safeText(detail.llmReason),
      capabilities: [...(detail.llmCapabilities || [])],
    };
    entry.autoApproval = {
      status: detail.autoStatus,
      reason: safeText(detail.autoReason),
      blockedCapabilities: [...(detail.blockedCapabilities || [])],
      unknownMinConfidence: wideUnknownMinConfidence(),
    };
    if (!existing) entry.policyAtRequest = currentPolicy();
    entry.reviewHints = computeHints(entry);
    entries.set(detail.requestID, entry);
  }

  function recordEvaluation(
    sessionID: string,
    detail: PendingPermissionDetail,
    userRequest?: string,
  ): void {
    if (!isEnabled() || !sessionID || !detail?.requestID) return;
    const entries = sessionEntries(sessionID);
    let entry = entries.get(detail.requestID);
    if (!entry) {
      entry = newEntry(sessionID, detail, {
        workspaceRoot: services.workspaceRoot,
        safeRoots: services.safeRoots || [],
        toolchainRoots: services.toolchainRoots || [],
      });
      entries.set(detail.requestID, entry);
    }
    const policy = currentPolicy();
    const strictUnknown = Boolean(
      entry.local.capabilities.includes("unknown") &&
        policy?.preset === "wide" &&
        policy.allowMediumRisk &&
        policy.allowHighRisk,
    );
    const classified = classifyLlmCapabilities(
      entry.local.capabilities,
      detail.llmCapabilities || [],
      policy,
      { strict: strictUnknown },
    );
    entry.llm = {
      status: detail.llmStatus,
      model: detail.llmModel,
      decision: detail.llmDecision,
      confidence: detail.llmConfidence,
      reason: safeText(detail.llmReason),
      capabilities: [...(detail.llmCapabilities || [])],
      ignoredCapabilities: classified.ignored,
      addedCapabilities: classified.added,
    };
    entry.autoApproval = {
      status: detail.autoStatus,
      reason: safeText(detail.autoReason),
      blockedCapabilities: [...(detail.blockedCapabilities || [])],
      unknownMinConfidence: wideUnknownMinConfidence(),
    };
    const request = safeUserRequest(userRequest);
    if (request) entry.userRequest = request;
    entry.reviewHints = computeHints(entry);
  }

  function recordDecision(
    sessionID: string,
    requestID: string,
    outcome: PermissionReportOutcome,
    reason?: string,
    detail?: PendingPermissionDetail,
  ): void {
    if (!isEnabled() || !sessionID || !requestID) return;
    const entry = entriesBySession.get(sessionID)?.get(requestID);
    if (!entry) return;
    if (detail) {
      // La evaluación se registra antes de decidir; refrescar aquí evita que
      // el informe final conserve `evaluating` en una solicitud ya resuelta.
      entry.autoApproval = {
        status: detail.autoStatus,
        reason: safeText(detail.autoReason),
        blockedCapabilities: [...(detail.blockedCapabilities || [])],
        unknownMinConfidence: wideUnknownMinConfidence(),
      };
    }
    entry.outcome = outcome;
    entry.outcomeReason = reason ? truncateText(redactSecrets(reason), 1200) : undefined;
    entry.decidedAt = Date.now();
    entry.policyAtDecision = currentPolicy();
    entry.reviewHints = computeHints(entry);
  }

  function recordSettled(sessionID: string, requestID: string, reason?: string): void {
    if (!isEnabled() || !sessionID || !requestID) return;
    const entry = entriesBySession.get(sessionID)?.get(requestID);
    if (!entry || entry.outcome !== "pending") return;
    entry.outcome = "already-settled";
    entry.outcomeReason = safeText(reason || "resuelta fuera de Telegram");
    entry.decidedAt = Date.now();
    entry.policyAtDecision = currentPolicy();
    entry.reviewHints = computeHints(entry);
  }

  function collect(sessionIDs: readonly string[]): PermissionReportEntry[] {
    const unique = new Set(sessionIDs.filter(Boolean));
    const result: PermissionReportEntry[] = [];
    for (const sessionID of unique) {
      for (const entry of entriesBySession.get(sessionID)?.values() || []) result.push(entry);
    }
    return result.sort((left, right) => left.at - right.at);
  }

  function countsFor(entries: readonly PermissionReportEntry[]): PermissionReportCounts {
    const counts = emptyCounts();
    for (const entry of entries) countEntry(counts, entry.outcome);
    return counts;
  }

  function reportDirectoryInfo(): { value: string; error?: string } {
    const configured = String(CONFIG.PERMISSION_REPORT_DIR || "").trim();
    if (!configured) return { value: "" };
    const normalized = normalizeConfiguredPath(configured);
    if (normalized.error) return { value: "", error: normalized.error };
    const value = path.isAbsolute(normalized.value)
      ? normalized.value
      : path.resolve(services.workspaceRoot, normalized.value);
    return { value };
  }

  /** Ruta absoluta efectiva del informe, o "" cuando está desactivado o mal configurado. */
  function directory(): string {
    if (!isEnabled()) return "";
    const info = reportDirectoryInfo();
    if (info.error) {
      services.logger.warn(
        `[telegram-notify] Directorio de informes ignorado: ${info.error}`,
      );
    }
    return info.value;
  }

  function writeReport(fileBase: string, report: unknown): string {
    const info = reportDirectoryInfo();
    if (!info.value) {
      throw new Error(info.error || t("report.dir_invalid"));
    }
    const directory = info.value;
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const file = path.join(directory, `${fileBase}.json`);
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(report, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.renameSync(temp, file);
    return file;
  }

  function reportBody(
    entries: readonly PermissionReportEntry[],
    meta: PermissionReportSessionMeta,
  ): Record<string, unknown> {
    const counts = countsFor(entries);
    const hints = new Set<string>();
    for (const entry of entries) for (const hint of entry.reviewHints) hints.add(hint);
    const unknownByReason: Record<string, number> = {};
    let unknownEntries = 0;
    for (const entry of entries) {
      if (!entry.local.capabilities.includes("unknown")) continue;
      unknownEntries += 1;
      const code = entry.local.reasonCode || "unknown";
      unknownByReason[code] = (unknownByReason[code] || 0) + 1;
    }
    return {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      pluginVersion: services.pluginVersionLabel?.() || "",
      pluginFingerprint:
        services.pluginFingerprint?.() || resolvePluginFingerprint(),
      runtimeVersion: services.versionLabel?.() || "",
      unknownSummary: {
        entries: unknownEntries,
        byReasonCode: unknownByReason,
      },
      session: {
        rootSessionID: meta.rootSessionID,
        treeSessionIDs: [...meta.sessionIDs],
        project: meta.project || services.projectName,
        branch: meta.branch || services.currentGitBranch,
        model: meta.model || services.autoApproval?.modelLabel?.() || "",
        agent: meta.agent || "",
        title: meta.title || "",
        outcome: meta.outcome,
        startedAt: meta.startedAt || 0,
        completedAt: meta.completedAt || Date.now(),
      },
      environment: {
        workspaceRoot: services.workspaceRoot,
        sessionDirectories: [
          ...new Set(
            entries
              .flatMap((entry) => [entry.workspaceRoot, entry.cwd || ""])
              .filter(Boolean),
          ),
        ],
        safePaths: [...(services.safeRoots || [])],
        toolchainPaths: [...(services.toolchainRoots || [])],
        enforceWorkspaceIsolation: CONFIG.ENFORCE_WORKSPACE_ISOLATION,
      },
      autoApproval: {
        enabled: Boolean(services.autoApproval?.isEnabled?.()),
        preset: currentPolicy()?.preset || "none",
        model: services.autoApproval?.modelLabel?.() || "",
        unknownMinConfidence: wideUnknownMinConfidence(),
        policy: currentPolicy(),
      },
      counts,
      reviewHints: [...hints],
      entries,
      notes: [
        "Los comandos y solicitudes están redactados; no se guardan secretos.",
        "El fichero se crea con permisos 0600.",
        "Revisa reviewHints y las entradas con outcome distinto de auto-approved.",
      ],
    };
  }

  function timestamp(): string {
    return new Date().toISOString().replace(/[-:.]/g, "").replace("Z", "");
  }

  function clearSessions(sessionIDs: readonly string[]): void {
    for (const sessionID of new Set(sessionIDs)) entriesBySession.delete(sessionID);
  }

  function flushRun(meta: PermissionReportSessionMeta): PermissionReportFlushResult {
    if (!isEnabled()) {
      return { ok: false, status: "disabled", error: t("report.disabled") };
    }
    const entries = collect(meta.sessionIDs);
    const counts = countsFor(entries);
    if (entries.length === 0) {
      // No se escriben informes vacíos: solo generan ruido y ficheros que no
      // aportan ninguna solicitud revisable.
      clearSessions(meta.sessionIDs);
      return {
        ok: true,
        status: "skipped",
        empty: true,
        path: "",
        total: 0,
        counts,
      };
    }
    try {
      const root = String(meta.rootSessionID || "session").replace(/[^a-zA-Z0-9_-]/g, "_");
      const file = writeReport(`permission-report-${timestamp()}-${root}`, reportBody(entries, meta));
      clearSessions(meta.sessionIDs);
      return {
        ok: true,
        status: "written",
        empty: false,
        path: file,
        total: entries.length,
        counts,
      };
    } catch (error) {
      services.logger.error(
        `[telegram-notify] No se pudo escribir el informe de permisos de ${meta.rootSessionID || "la sesión"}:`,
        error,
      );
      return { ok: false, status: "error", error: redactSecrets(String(error)) };
    }
  }

  function flushAll(outcome = "plugin-stop"): PermissionReportFlushResult {
    if (!isEnabled()) {
      return { ok: false, status: "disabled", error: t("report.disabled") };
    }
    const sessionIDs = [...entriesBySession.keys()];
    const entries = collect(sessionIDs);
    const counts = countsFor(entries);
    if (!entries.length) {
      // Al parar no se crea un informe vacío: sería un fichero por cada
      // reinicio. El cierre de un run sí lo escribe (ver flushRun).
      return { ok: true, status: "skipped", empty: true, path: "", total: 0, counts };
    }
    try {
      const file = writeReport(`permission-report-${timestamp()}-shutdown`, reportBody(entries, {
        rootSessionID: "shutdown",
        sessionIDs,
        outcome,
        project: services.projectName,
        branch: services.currentGitBranch,
        model: services.autoApproval?.modelLabel?.(),
        completedAt: Date.now(),
      }));
      clearSessions(sessionIDs);
      return {
        ok: true,
        status: "written",
        empty: false,
        path: file,
        total: entries.length,
        counts,
      };
    } catch (error) {
      services.logger.error("[telegram-notify] No se pudo escribir el informe de permisos al parar:", error);
      return { ok: false, status: "error", error: redactSecrets(String(error)) };
    }
  }

  function clearAll(): void {
    entriesBySession.clear();
  }

  function clearSession(sessionID: string): void {
    entriesBySession.delete(sessionID);
  }

  return {
    isEnabled,
    directory,
    recordRequest,
    recordEvaluation,
    recordDecision,
    recordSettled,
    flushRun,
    flushAll,
    clearAll,
    clearSession,
  };
}

export type PermissionReportService = ReturnType<typeof createPermissionReport>;
