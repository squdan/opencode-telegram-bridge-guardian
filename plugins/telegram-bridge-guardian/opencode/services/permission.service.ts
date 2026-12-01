/*
 * Flujo de permisos: correlación, agrupación, tarjetas y respuestas V2.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { createHash, randomBytes } from "node:crypto";
import { CONFIG } from "../../shared/config";
import { formatPermissionSavePatterns } from "../formatting/permission-patterns";
import { formatPermissionRecommendation } from "../formatting/permission-recommendation";
import { preservesShellStructure, redactForAnalysis, redactSecrets } from "../../shared/redaction";
import { asObject, firstString, truncateText } from "../../shared/text";
import { extractRequestID } from "../payload";
import { withTimeout } from "../../shared/time";
import { resolvePreviousTurnContext, resolveUserRequestText } from "./user-request.service";
import { createProjectScriptResolver } from "./project-scripts.service";
import { createPermissionRequestService } from "./permission-request.service";
import { createPermissionAudit } from "./permission-audit.service";
import { createPermissionSessionResolver } from "./permission-session.service";
import { toItems } from "../adapters/pagination";
import { createToolInputCache } from "./tool-input-cache.service";
import type { CardContext } from "../ports/notifications";
import type { OutboundMessage } from "../../contracts/channel";
import type { PermissionRequest } from "../../contracts/runtime";
import { t } from "../../shared/i18n/index";
import { detectPlatform } from "../../command-analysis/index.ts";
import type {
  PendingPermission,
  PendingPermissionDetail,
  PermissionDecision,
  PreviousTurnContext,
} from "../types";
import type { PluginServices } from "../../kernel/plugin-services";
import { oneLine, escapeHtml } from "../../shared/presentation-text";
import { formatDuration } from "../../shared/time";

type MessageMarkup = unknown;

/**
 * Solo un error que identifica explícitamente la solicitud de permiso cuenta
 * como «ya resuelta». Un `session not found`, un 404 de transporte o un error
 * genérico no deben retirar la tarjeta.
 */
export function isPermissionNotFound(error: unknown): boolean {
  const code = String((error as { code?: unknown })?.code || "");
  if (/PERMISSION_(?:REQUEST_)?NOT_FOUND/i.test(code)) return true;
  const message = String(error);
  if (
    /\bpermission(?:[._\s-]*(?:request|id))?[._\s-]*not[._\s-]*found\b/i.test(
      message,
    )
  ) {
    return true;
  }
  const status = Number((error as { status?: unknown })?.status);
  return status === 404 && /\bpermission\b/i.test(message);
}

export function createPermissionManager(services: PluginServices) {
  const autoEvaluationKeys = new Set<string>();
  const permissionAudit = createPermissionAudit(services);
  const projectScriptsFor = createProjectScriptResolver(services.workspaceRoot);
  const resolveSessionRoot = createPermissionSessionResolver(services);

  const toolInputs = createToolInputCache({
    captured: services.capturedToolInputsBySessionAndCall,
    streaming: services.streamingToolInputBuffersBySessionAndCall,
  });

  function pruneToolInputs(force = false): void {
    toolInputs.prune(force);
  }

  function setToolInput(sessionID: string, toolID: string, name: string, input: unknown): void {
    toolInputs.set(sessionID, toolID, name, input);
  }

  const permissionRequests = createPermissionRequestService({
    workspaceRoot: services.workspaceRoot,
    safeRoots: services.safeRoots || [],
    toolchainRoots: services.toolchainRoots || [],
    capturedInputs: services.capturedToolInputsBySessionAndCall,
    resolveSessionRoot: (sessionID) => resolveSessionRoot(sessionID),
    projectScriptsFor,
    platform: detectPlatform(process.platform, process.env, services.workspaceRoot),
  });

  async function buildPendingDetail(
    canonical: any,
    requestID: string,
    sessionID: string,
  ): Promise<PendingPermissionDetail> {
    const descriptor = permissionRequests.describeDetails(canonical, sessionID);
    const savePatterns = formatPermissionSavePatterns(canonical?.save);
    const {
      recommendation,
      analysis: capabilityAnalysis,
      workspaceRoot,
    } = await permissionRequests.recommend(descriptor, sessionID, savePatterns);
    const objectives = [...(capabilityAnalysis.objectives || [])]
      .sort((left, right) => {
        const weight = (kind: string) => (kind === "tests" || kind === "build" ? 0 : 1);
        return weight(left.kind) - weight(right.kind);
      })
      .map(
        (objective) =>
          truncateText(
            `${objective.summary}${objective.targets.length ? ` [${objective.targets.slice(0, 3).join(", ")}]` : ""}`,
            160,
          ),
      );
    const primaryObjective = (capabilityAnalysis.objectives || []).find(
      (objective) => objective.kind !== "navigate" && objective.kind !== "toolchain",
    );
    const intent = primaryObjective?.summary
      || (capabilityAnalysis.capabilities.includes("tests")
        ? t("permission.intent.tests")
        : t("permission.intent.generic", { action: descriptor.action || t("permission.action") }));
    const testsNote = capabilityAnalysis.capabilities.includes("tests")
      ? "\n🧪 Tests/build del proyecto detectados"
      : "";
    const objectivesNote = objectives.length
      ? `\n🎯 Objetivos: ${objectives.slice(0, 4).join(" · ")}`
      : "";
    const analysisText = redactForAnalysis(`${descriptor.rawDetail}${descriptor.provenance}`);
    const commandForAnalysis = redactForAnalysis(descriptor.command);
    const cwdLine = descriptor.cwd
      ? `\n📂 cwd: ${truncateText(redactSecrets(descriptor.cwd), 200)}`
      : "";
    const shellAction = [
      "bash",
      "shell",
      "execute",
      "exec",
      "run",
      "command",
      "terminal",
    ].includes(descriptor.action.trim().toLowerCase());
    const integrity = {
      hasCommand: shellAction
        ? Boolean(descriptor.command)
        : Boolean(descriptor.command || descriptor.rawDetail || descriptor.resources.length),
      truncated: descriptor.truncated,
      analysisSafe: preservesShellStructure(descriptor.rawDetail, analysisText),
    };

    let autoStatus: PendingPermissionDetail["autoStatus"] = "none";
    let autoReason = "";
    let blockedCapabilities: PendingPermissionDetail["blockedCapabilities"];
    let llmStatus: PendingPermissionDetail["llmStatus"] = "none";
    if (services.autoApproval?.isEnabled?.()) {
      llmStatus = services.llmAnalysis?.canAnalyze?.() ? "pending" : "unavailable";
      const precheck = services.autoApproval.precheck?.({
        recommendation,
        capabilities: capabilityAnalysis.capabilities,
        integrity,
      });
      if (precheck && precheck.decision !== "approve") {
        autoStatus = "blocked";
        autoReason = precheck.reason;
        blockedCapabilities = precheck.blockedCapabilities;
      } else if (recommendation.decision === "deny") {
        autoStatus = "blocked";
        autoReason = t("auto.reason.local_deny");
      } else {
        autoStatus = "evaluating";
      }
    } else {
      const reason = services.autoApproval?.inactiveReason?.();
      if (reason) {
        autoStatus = "inactive";
        autoReason = reason;
      }
    }

    const detail: PendingPermissionDetail = {
      requestID,
      baseSummary: descriptor.summary,
      analysisSummary: `[${descriptor.action}] ${analysisText}${cwdLine}`,
      summary: `${intent}${cwdLine}${savePatterns.text}${testsNote}${objectivesNote}\n${formatPermissionRecommendation(recommendation)}`,
      recommendation,
      capabilities: capabilityAnalysis.capabilities,
      action: descriptor.action,
      command: descriptor.command,
      commandForAnalysis,
      // El hash cubre exactamente el texto redactado que verá el LLM; así la
      // verificación de integridad no obliga a enviar el comando sin redactar.
      commandHash: createHash("sha256")
        .update(commandForAnalysis)
        .digest("hex"),
      intent,
      cwd: descriptor.cwd || undefined,
      cwdEffective: descriptor.cwd || workspaceRoot,
      cwdSource: descriptor.cwd ? "event" : "workspace-fallback",
      integrity,
      autoStatus,
      autoReason,
      blockedCapabilities,
      capabilityReasons: capabilityAnalysis.reasons,
      reasonCodes: capabilityAnalysis.reasonCodes,
      objectives,
      selection: capabilityAnalysis.selection,
      llmStatus,
    };
    services.permissionReport?.recordRequest?.(sessionID, detail, {
      workspaceRoot,
      safeRoots: services.safeRoots || [],
      toolchainRoots: services.toolchainRoots || [],
    });
    return detail;
  }

  function refreshPendingSummary(pending: PendingPermission): void {
    pending.summary = pending.details.map((item) => item.summary).join("\n");
  }

  function removeRequestFromPending(pending: PendingPermission, requestID: string): void {
    pending.requestIDs = pending.requestIDs.filter((id) => id !== requestID);
    pending.details = pending.details.filter((item) => item.requestID !== requestID);
    refreshPendingSummary(pending);
    services.permissionCardTokenByRequest.delete(`${pending.sessionID}:${requestID}`);
    if (pending.requestIDs.length === 0) removePendingPermission(pending.token);
  }

  function scheduleCardDelivery(token: string, delayMs = CONFIG.PERMISSION_GROUP_WINDOW_MS): void {
    const pending = services.pendingPermissionCardsByToken.get(token);
    if (!pending || pending.sent || pending.sending || pending.resolving) return;
    if (pending.autoEvaluations > 0) return;
    if (pending.flushTimer) clearTimeout(pending.flushTimer);
    pending.flushTimer = setTimeout(() => {
      pending.flushTimer = null;
      if (services.isShuttingDown || services.abortController.signal.aborted) return;
      void deliverPermissionCard(token).catch((error) => {
        services.logger.error("[telegram-notify] Error enviando grupo de permisos:", error);
        const current = services.pendingPermissionCardsByToken.get(token);
        if (current) {
          current.sending = false;
          schedulePermissionRetry(token, permissionRetryDelay(current.sendAttempts));
        }
      });
    }, delayMs);
  }

  function startAutoEvaluations(pending: PendingPermission): void {
    if (!services.autoApproval?.isEnabled?.() || pending.uncertain) {
      // La opción pudo desactivarse entre la creación del detalle y el arranque
      // de la evaluación, o el grupo ya quedó incierto. No dejar contadores
      // colgados que impidan la tarjeta.
      for (const detail of pending.details) {
        if (detail.llmStatus === "pending") {
          detail.llmStatus = "failed";
          detail.llmReason = pending.uncertain
            ? t("permission.auto.uncertain")
            : t("permission.auto.disabled");
        }
        if (detail.autoStatus === "evaluating") {
          detail.autoStatus = "blocked";
          detail.autoReason = t("permission.auto.disabled");
        }
      }
      pending.autoEvaluations = 0;
      return;
    }
    if (!services.llmAnalysis?.canAnalyze?.()) {
      for (const detail of pending.details) {
        if (detail.llmStatus === "pending") {
          detail.llmStatus = "unavailable";
          detail.llmReason = t("permission.auto.llm_unavailable");
        }
        if (detail.autoStatus === "evaluating") {
          detail.autoStatus = "failed";
          detail.autoReason = t("permission.auto.llm_unavailable");
        }
      }
      pending.autoEvaluations = 0;
      return;
    }
    for (const detail of pending.details) {
      if (detail.llmStatus !== "pending") continue;
      const key = `${pending.token}:${detail.requestID}`;
      if (autoEvaluationKeys.has(key)) continue;
      autoEvaluationKeys.add(key);
      void evaluatePendingRequest(pending.token, detail.requestID)
        .catch((error: unknown) => {
          services.logger.error(
            `Error evaluando la solicitud ${detail.requestID} de ${pending.sessionID}:`,
            error,
          );
        })
        .finally(() => {
          autoEvaluationKeys.delete(key);
        });
    }
  }

  async function evaluatePendingRequest(token: string, requestID: string): Promise<void> {
    const pending = services.pendingPermissionCardsByToken.get(token);
    if (!pending) return;
    const detail = pending.details.find((item) => item.requestID === requestID);
    if (!detail || detail.llmStatus !== "pending") {
      pending.autoEvaluations = Math.max(0, pending.autoEvaluations - 1);
      if (
        pending.autoEvaluations === 0 &&
        pending.requestIDs.length > 0 &&
        services.pendingPermissionCardsByToken.get(token) === pending
      ) {
        scheduleCardDelivery(pending.token, 0);
      }
      return;
    }

    const session = services.sessionStatesByID.get(pending.sessionID);
    const notBefore = session?.runRequestAt || session?.startedAt || 0;
    // El plan pudo terminar después de `runRequestAt` si la solicitud estaba en
    // cola; para el turno anterior se usa el inicio real del run.
    const previousBefore = session?.startedAt || session?.runRequestAt || 0;
    let userRequest = "";
    let previousTurn: PreviousTurnContext | null = null;
    try {
      userRequest = await resolveUserRequestText(services, pending.sessionID, {
        notBefore,
      });
      previousTurn = await resolvePreviousTurnContext(services, pending.sessionID, {
        notBefore: previousBefore,
      });
    } catch (error) {
      services.logger.warn(
        `No se pudo obtener la solicitud original de ${pending.sessionID} para el análisis:`,
        error,
      );
    }
    let evaluation: Awaited<ReturnType<typeof services.autoApproval.evaluate>>;
    try {
      evaluation = await services.autoApproval.evaluate({
        projectName: session?.projectLabel || services.projectName,
        branchName: session?.branchName || services.currentGitBranch || "sin Git",
        sessionID: pending.sessionID,
        summary: detail.analysisSummary,
        command: detail.commandForAnalysis ?? redactForAnalysis(detail.command),
        action: detail.action,
        capabilities: detail.capabilities,
        workspace: session?.directory || services.workspaceRoot,
        userRequest,
        previousTurn,
        safeRoots: services.safeRoots || [],
        commandHash: detail.commandHash,
        recommendation: detail.recommendation,
        integrity: detail.integrity,
      });
    } catch (error) {
      services.logger.error(
        `Error interno evaluando la autoaprobación de ${pending.sessionID}/${requestID}:`,
        error,
      );
      evaluation = {
        kind: "manual",
        reason: t("permission.audit.internal_error", {
          detail: redactSecrets(String(error)),
        }),
      };
    }

    const currentPending = services.pendingPermissionCardsByToken.get(token);
    if (!currentPending) return;
    const currentDetail = currentPending.details.find((item) => item.requestID === requestID);
    if (!currentDetail || currentDetail.llmStatus !== "pending") {
      currentPending.autoEvaluations = Math.max(0, currentPending.autoEvaluations - 1);
      if (
        currentPending.autoEvaluations === 0 &&
        currentPending.requestIDs.length > 0 &&
        services.pendingPermissionCardsByToken.get(token) === currentPending
      ) {
        scheduleCardDelivery(currentPending.token, 0);
      }
      return;
    }

    currentPending.autoEvaluations = Math.max(0, currentPending.autoEvaluations - 1);
    const assessment = evaluation.assessment;
    const evaluationReason = "reason" in evaluation ? evaluation.reason : "";
    if (assessment) {
      currentDetail.llmStatus = "ok";
      currentDetail.llmDecision = assessment.decision;
      currentDetail.llmReason = assessment.reason;
      currentDetail.llmConfidence = assessment.confidence;
      currentDetail.llmCapabilities = assessment.capabilities;
      currentDetail.llmModel = services.autoApproval?.modelLabel?.() || "";
    } else {
      currentDetail.llmStatus = "failed";
      currentDetail.llmReason = evaluationReason;
    }
    services.permissionReport?.recordEvaluation?.(
      currentPending.sessionID,
      currentDetail,
      userRequest,
    );

    const wasBlocked = currentDetail.autoStatus === "blocked";
    const auditBase = {
      sessionID: currentPending.sessionID,
      requestID,
      action: currentDetail.action,
      commandHash: currentDetail.commandHash,
      capabilities: currentDetail.capabilities,
      recommendation: `${currentDetail.recommendation.decision}/${currentDetail.recommendation.risk}`,
      localDecision: `${currentDetail.recommendation.decision}/${currentDetail.recommendation.risk}`,
      localReason: currentDetail.recommendation.reason,
      localReasonCode: currentDetail.recommendation.code,
      localReasonParams: currentDetail.recommendation.params,
      summary: permissionAudit.summary(currentDetail),
      llm: services.autoApproval?.modelLabel?.(),
      llmModel: currentDetail.llmModel || services.autoApproval?.modelLabel?.(),
      llmDecision: assessment?.decision,
      llmReason: assessment?.reason ?? evaluationReason,
      llmConfidence: assessment?.confidence,
      llmCapabilities: assessment?.capabilities,
    };

    if (evaluation.kind === "approve") {
      const precheck = services.autoApproval?.precheck?.({
        recommendation: currentDetail.recommendation,
        capabilities: currentDetail.capabilities,
        integrity: currentDetail.integrity,
      });
      if (
        !services.autoApproval?.isEnabled?.() ||
        currentDetail.recommendation.decision === "deny" ||
        (precheck && precheck.decision !== "approve")
      ) {
        currentDetail.autoStatus = "blocked";
        currentDetail.autoReason =
          precheck?.reason || t("permission.auto.policy_changed");
        await services.auditLog?.record?.({
          ...auditBase,
          kind: "manual",
          reason: currentDetail.autoReason,
        });
      } else {
        await autoApprovePendingRequest(currentPending, currentDetail);
      }
    } else if (evaluation.kind === "deny") {
      if (!wasBlocked) {
        currentDetail.autoStatus = "denied";
        currentDetail.autoReason = evaluation.reason;
      }
      await services.auditLog?.record?.({
        ...auditBase,
        kind: wasBlocked ? "manual" : "auto-denied",
        reason: wasBlocked ? currentDetail.autoReason : evaluation.reason,
      });
      services.permissionReport?.recordDecision?.(
        currentPending.sessionID,
        requestID,
        wasBlocked ? "blocked" : "auto-denied",
        wasBlocked ? currentDetail.autoReason : evaluation.reason,
        currentDetail,
      );
    } else {
      if (!wasBlocked) {
        currentDetail.autoStatus = "failed";
        currentDetail.autoReason = evaluation.reason;
      }
      await services.auditLog?.record?.({
        ...auditBase,
        kind: "manual",
        reason: wasBlocked ? currentDetail.autoReason : evaluation.reason,
      });
      services.permissionReport?.recordDecision?.(
        currentPending.sessionID,
        requestID,
        wasBlocked ? "blocked" : "failed",
        wasBlocked ? currentDetail.autoReason : evaluation.reason,
        currentDetail,
      );
    }

    const stillPending = services.pendingPermissionCardsByToken.get(token) === currentPending;
    if (stillPending && currentPending.autoEvaluations === 0 && currentPending.requestIDs.length > 0) {
      scheduleCardDelivery(currentPending.token, 0);
    }
  }

  async function autoApprovePendingRequest(
    pending: PendingPermission,
    detail: PendingPermissionDetail,
  ): Promise<void> {
    const precheck = services.autoApproval?.precheck?.({
      recommendation: detail.recommendation,
      capabilities: detail.capabilities,
      integrity: detail.integrity,
    });
    if (
      !services.autoApproval?.isEnabled?.() ||
      detail.recommendation.decision === "deny" ||
      (precheck && precheck.decision !== "approve")
    ) {
      detail.autoStatus = "blocked";
      detail.autoReason = precheck?.reason || t("permission.auto.policy_blocked");
      services.permissionReport?.recordDecision?.(
        pending.sessionID,
        detail.requestID,
        "blocked",
        detail.autoReason,
        detail,
      );
      return;
    }

    if (typeof services.ctx?.permission?.get === "function") {
      try {
        const fetchedResult = await withTimeout(
          services.ctx.permission.get({
            sessionID: pending.sessionID,
            requestID: detail.requestID,
          }),
          CONFIG.PERMISSION_TIMEOUT_MS,
          "permission.get",
        );
        const fetched = asObject(fetchedResult);
        const fetchedID = extractRequestID(fetched);
        const fetchedSessionID = firstString(fetched?.sessionID, fetched?.sessionId);
        if (!fetchedResult || Object.keys(fetched).length === 0) {
          services.permissionReport?.recordDecision?.(
            pending.sessionID,
            detail.requestID,
            "already-settled",
            "la solicitud ya no estaba pendiente en OpenCode",
            detail,
          );
          removeRequestFromPending(pending, detail.requestID);
          await services.telegramClient.sendMessage(
            t("permission.auto_already_settled", { request: detail.requestID }),
          );
          return;
        }
        if (fetchedID !== detail.requestID || fetchedSessionID !== pending.sessionID) {
          detail.autoStatus = "failed";
          detail.autoReason = t("permission.auto.mismatch");
          services.permissionReport?.recordDecision?.(
            pending.sessionID,
            detail.requestID,
            "failed",
            detail.autoReason,
            detail,
          );
          await services.telegramClient.sendMessage(
            t("permission.auto_mismatch", { request: detail.requestID }),
          );
          return;
        }
      } catch (error) {
        if (isPermissionNotFound(error)) {
          services.permissionReport?.recordDecision?.(
            pending.sessionID,
            detail.requestID,
            "already-settled",
            "la solicitud ya no estaba pendiente en OpenCode",
            detail,
          );
          removeRequestFromPending(pending, detail.requestID);
          await services.telegramClient.sendMessage(
            t("permission.auto_already_settled", { request: detail.requestID }),
          );
          return;
        }
        services.logger.error(
          `No se pudo verificar la solicitud ${detail.requestID} de ${pending.sessionID} antes de la autoaprobación:`,
          error,
        );
        detail.autoStatus = "failed";
        detail.autoReason = t("permission.auto.verify_failed", {
          detail: redactSecrets(String(error)),
        });
        services.permissionReport?.recordDecision?.(
          pending.sessionID,
          detail.requestID,
          "failed",
          detail.autoReason,
          detail,
        );
        await services.telegramClient.sendMessage(
          t("permission.auto_verify_failed", {
            request: detail.requestID,
            detail: redactSecrets(String(error)),
          }),
        );
        return;
      }
    }

    // Se marca antes de esperar la confirmación para que el evento
    // `permission.replied` no reste dos veces `autoEvaluations`.
    detail.autoStatus = "approved";
    detail.autoReason = "";
    try {
      await withTimeout(
        services.ctx.permission.reply({
          sessionID: pending.sessionID,
          requestID: detail.requestID,
          decision: "once",
        }),
        CONFIG.PERMISSION_TIMEOUT_MS,
        "permission.reply",
      );
    } catch (error) {
      services.logger.error(
        `No se pudo autoaprobar la solicitud ${detail.requestID} de ${pending.sessionID}:`,
        error,
      );
      detail.autoStatus = "failed";
      detail.autoReason = redactSecrets(String(error));
      if (/permission\.reply timeout/i.test(String(error))) pending.uncertain = true;
      services.permissionReport?.recordDecision?.(
        pending.sessionID,
        detail.requestID,
        "failed",
        detail.autoReason,
        detail,
      );
      await services.telegramClient.sendMessage(
        pending.uncertain
          ? t("permission.auto_timeout_uncertain", { request: detail.requestID })
          : t("permission.auto_timeout_failed", {
              request: detail.requestID,
              detail: redactSecrets(String(error)),
            }),
      );
      return;
    }

    const auditRecordID = permissionAudit.record(
      "auto-approved",
      pending,
      detail,
      services.autoApproval.modelLabel(),
    );
    services.permissionReport?.recordDecision?.(
      pending.sessionID,
      detail.requestID,
      "auto-approved",
      t("permission.audit.auto_ok"),
      detail,
    );
    storeDecidedSnapshot(auditRecordID, pending, "auto", detail);
    const autoCard = CONFIG.NOTIFY_ON_AUTO_APPROVE
      ? services.notifications.autoApproved(pending, cardContext(pending.sessionID), {
          canAnalyze: Boolean(services.llmAnalysis?.canAnalyze?.()),
          recordID: auditRecordID,
          detailID: auditRecordID,
        })
      : null;
    removeRequestFromPending(pending, detail.requestID);

    await services.auditLog?.record?.({
      kind: "auto-approved",
      sessionID: pending.sessionID,
      requestID: detail.requestID,
      action: detail.action,
      commandHash: detail.commandHash,
      capabilities: detail.capabilities,
      recommendation: `${detail.recommendation.decision}/${detail.recommendation.risk}`,
      localDecision: `${detail.recommendation.decision}/${detail.recommendation.risk}`,
      localReason: detail.recommendation.reason,
      localReasonCode: detail.recommendation.code,
      localReasonParams: detail.recommendation.params,
      summary: permissionAudit.summary(detail),
      llm: services.autoApproval.modelLabel(),
      llmModel: detail.llmModel || services.autoApproval.modelLabel(),
      llmDecision: detail.llmDecision,
      llmReason: detail.llmReason,
      llmConfidence: detail.llmConfidence,
      llmCapabilities: detail.llmCapabilities,
      reason: t("permission.audit.auto_ok"),
    });

    if (autoCard) {
      await sendNotification(autoCard, { disableNotification: true });
    }
  }

  async function sendNotification(
    message: OutboundMessage,
    options: { disableNotification?: boolean; critical?: boolean } = {},
  ): Promise<{ ok: boolean; messageId: number | null }> {
    const result = await services.channel.send({
      ...message,
      ...(options.disableNotification ? { silent: true } : {}),
      ...(options.critical ? { critical: true } : {}),
    });
    return {
      ok: result.ok,
      messageId: result.messageID ? Number(result.messageID) : null,
    };
  }

  function cardContext(sessionID: string): CardContext {
    const state = services.sessionStatesByID.get(sessionID);
    return {
      project: state?.projectLabel || services.projectName,
      branch: state?.branchName || services.currentGitBranch,
      model: state?.modelName || t("common.unknown"),
      agent: services.displayAgent(state?.agentName || "") || t("common.unknown"),
    };
  }

  function storeDecidedSnapshot(
    id: string,
    pending: PendingPermission,
    decision: PermissionDecision | "auto",
    detail: PendingPermissionDetail,
  ): void {
    const registry = services.decidedPermissionSnapshotsByID;
    if (!registry || !id || !detail) return;
    // El snapshot se conserva hasta que empiece otra petición o se pare el
    // plugin. No caduca por tiempo: sus botones deben seguir auditables.
    registry.set(id, {
      id,
      sessionID: pending.sessionID,
      decision,
      decidedAt: Date.now(),
      requestIDs: [detail.requestID],
      details: [detail],
      sourceMessageID: pending.sourceMessageID,
      action: pending.action,
      alwaysSafe: pending.alwaysSafe,
      createdAt: pending.createdAt,
    });
  }

  function decidedSnapshotAsPending(id: string): PendingPermission | null {
    const registry = services.decidedPermissionSnapshotsByID;
    const snapshot = registry?.get?.(id);
    if (!snapshot) return null;
    return {
      token: snapshot.id,
      sessionID: snapshot.sessionID,
      requestIDs: snapshot.requestIDs,
      details: snapshot.details,
      summary: snapshot.details.map((item) => item.summary).join("\n"),
      createdAt: snapshot.createdAt,
      sourceMessageID: snapshot.sourceMessageID,
      action: snapshot.action,
      groupKey: "",
      flushTimer: null,
      resolving: false,
      sent: true,
      sending: false,
      sendAttempts: 0,
      alwaysSafe: snapshot.alwaysSafe,
      uncertain: false,
      autoEvaluations: 0,
    };
  }

  async function sendCardMessage(
    text: string,
    replyMarkup: MessageMarkup,
    options: { parseMode?: "HTML"; disableNotification?: boolean; critical?: boolean } = {},
  ): Promise<{ ok: boolean; messageId: number | null }> {
    const result = await services.channel.send({
      text,
      format: "html",
      ...(replyMarkup ? { channelData: { replyMarkup } } : {}),
      ...(options.disableNotification ? { silent: true } : {}),
      ...(options.critical ? { critical: true } : {}),
    });
    return {
      ok: result.ok,
      messageId: result.messageID ? Number(result.messageID) : null,
    };
  }

  function permissionButtons(
    token: string,
    alwaysSafe: boolean,
    hasAdvisory = false,
  ): MessageMarkup {
    return services.notifications.permissionKeyboard(
      token,
      alwaysSafe,
      hasAdvisory,
      Boolean(services.llmAnalysis?.canAnalyze?.()),
    );
  }

  function removePendingPermission(token: string): void {
    const pending = services.pendingPermissionCardsByToken.get(token);
    if (!pending) return;
    if (pending.flushTimer) clearTimeout(pending.flushTimer);
    pending.flushTimer = null;
    for (const requestID of pending.requestIDs) {
      services.permissionCardTokenByRequest.delete(`${pending.sessionID}:${requestID}`);
    }
    if (
      pending.groupKey &&
      services.permissionCardTokenByGroupKey.get(pending.groupKey) === token
    ) {
      services.permissionCardTokenByGroupKey.delete(pending.groupKey);
    }
    services.pendingPermissionCardsByToken.delete(token);
    services.sessionTree?.invalidatePermissionListCache?.(pending.sessionID);
  }

  function pruneExpiredPermissions(): void {
    const now = Date.now();
    for (const [token, pending] of services.pendingPermissionCardsByToken) {
      if (now - pending.createdAt > CONFIG.PENDING_PERMISSION_TTL_MS) {
        for (const detail of pending.details) {
          services.permissionReport?.recordDecision?.(
            pending.sessionID,
            detail.requestID,
            "expired",
            t("permission.expired_reason"),
          );
        }
        removePendingPermission(token);
        continue;
      }
      if (
        !pending.reminded &&
        pending.sent &&
        now - pending.createdAt >= CONFIG.PENDING_REMINDER_MS &&
        services.isTelegramReady
      ) {
        pending.reminded = true;
        const first = pending.details[0];
        const text =
          `${t("permission.reminder", {
            duration: formatDuration(now - pending.createdAt),
          })}\n` +
          (first
            ? `${escapeHtml(first.action || t("permission.action"))} · ${escapeHtml(
                oneLine(first.intent || t("permission.intent.tests"), 120),
              )}\n`
            : "") +
          t("permission.requests_included", { count: pending.requestIDs.length });
        void sendCardMessage(text, permissionButtons(token, pending.alwaysSafe), {
          parseMode: "HTML",
          critical: true,
        }).catch((error: unknown) => {
          services.logger.warn("No se pudo enviar el recordatorio de permiso:", error);
        });
      }
    }
  }

  function permissionSourceMessageID(request: any): string {
    const source = asObject(request?.source);
    // Permission.Source documenta la procedencia del tool call. Agrupamos por
    // mensaje del asistente, no por source.id (que identifica cada tool call).
    return firstString(source.messageID, source.messageId, source.message_id);
  }

  async function submitPermissionDecision(
    token: string,
    decision: PermissionDecision,
  ): Promise<boolean> {
    pruneExpiredPermissions();
    const pending = services.pendingPermissionCardsByToken.get(token);
    if (!pending) {
      await services.telegramClient.sendMessage(
        t("permission.expired_id", { id: token }),
      );
      return false;
    }
    if (Date.now() - pending.createdAt > CONFIG.PENDING_PERMISSION_TTL_MS) {
      removePendingPermission(token);
      await services.telegramClient.sendMessage(
        t("permission.expired_local", { id: token }),
      );
      return false;
    }
    if (pending.uncertain) {
      await services.telegramClient.sendMessage(
        t("permission.uncertain_group", { id: token }),
      );
      return false;
    }
    if (decision === "always" && !pending.alwaysSafe) {
      await services.telegramClient.sendMessage(
        t("permission.always_disabled", { id: token }),
      );
      return false;
    }
    if (pending.resolving) {
      await services.telegramClient.sendMessage(
        t("permission.resolving", { id: token }),
      );
      return false;
    }
    if (pending.sending) {
      await services.telegramClient.sendMessage(
        t("permission.sending", { id: token }),
      );
      return false;
    }
    if (pending.autoEvaluations > 0) {
      await services.telegramClient.sendMessage(
        t("permission.evaluating", { id: token }),
      );
      return false;
    }

    pending.resolving = true;
    if (pending.flushTimer) {
      clearTimeout(pending.flushTimer);
      pending.flushTimer = null;
    }

    // OpenCode V2 rechaza todas las demás solicitudes pendientes de la MISMA
    // sesión cuando se responde "reject". No se debe intentar responderlas
    // una a una después del primer rechazo: ya habrán sido eliminadas.
    if (decision === "reject") {
      const otherGroups = [...services.pendingPermissionCardsByToken.entries()].filter(
        ([otherToken, other]) => otherToken !== token && other.sessionID === pending.sessionID,
      );
      try {
        const firstRequestID = pending.requestIDs[0];
        if (!firstRequestID)
          throw new Error("El grupo no contiene requestID pendientes verificables.");
        await withTimeout(
          services.ctx.permission.reply({
            sessionID: pending.sessionID,
            requestID: firstRequestID,
            decision,
          }),
          CONFIG.PERMISSION_TIMEOUT_MS,
          "permission.reply",
        );
        const detailIDs: string[] = [];
        for (const detail of pending.details) {
          await services.auditLog?.record?.({
            kind: "manual-rejected",
            sessionID: pending.sessionID,
            requestID: detail.requestID,
            action: detail.action,
            commandHash: detail.commandHash,
            capabilities: detail.capabilities,
            recommendation: `${detail.recommendation.decision}/${detail.recommendation.risk}`,
            localDecision: `${detail.recommendation.decision}/${detail.recommendation.risk}`,
            localReason: detail.recommendation.reason,
            localReasonCode: detail.recommendation.code,
            localReasonParams: detail.recommendation.params,
            summary: permissionAudit.summary(detail),
            llmModel: detail.llmModel || services.autoApproval?.modelLabel?.(),
            llmDecision: detail.llmDecision,
            llmReason: detail.llmReason,
            llmConfidence: detail.llmConfidence,
            llmCapabilities: detail.llmCapabilities,
            reason: t("permission.audit.manual_reject"),
          });
          services.permissionReport?.recordDecision?.(
            pending.sessionID,
            detail.requestID,
            "manual-rejected",
            t("permission.audit.manual_reject"),
          );
          const auditID = permissionAudit.record("manual-rejected", pending, detail);
          storeDecidedSnapshot(auditID, pending, "reject", detail);
          if (auditID) detailIDs.push(auditID);
        }
        const rejectedCard = services.notifications.permissionDecision(
          pending,
          "reject",
          true,
          cardContext(pending.sessionID),
          Date.now() - pending.createdAt,
          detailIDs,
          { canAnalyze: Boolean(services.llmAnalysis?.canAnalyze?.()) },
        );
        const rejectedText = `${rejectedCard.text}\n\n${t("permission.reject_other_groups", {
          id: token,
          other: otherGroups.length,
        })}`;
        const editedReject =
          services.channel.capabilities.edit && pending.messageID
            ? await services.channel.edit(String(pending.messageID), {
                ...rejectedCard,
                text: rejectedText,
              })
            : { ok: false };
        if (!editedReject.ok) {
          await services.channel.send({ ...rejectedCard, text: rejectedText });
        }
        for (const [otherToken, other] of [...services.pendingPermissionCardsByToken.entries()]) {
          if (other.sessionID === pending.sessionID) removePendingPermission(otherToken);
        }
        removePendingPermission(token);
        return true;
      } catch (error) {
        if (/permission\.reply timeout/i.test(String(error))) {
          // Un reject puede afectar a todos los permisos pendientes de la
          // sesión. Si vence el timeout, tampoco son fiables los otros grupos.
          for (const other of services.pendingPermissionCardsByToken.values()) {
            if (other.sessionID === pending.sessionID) other.uncertain = true;
          }
        }
        pending.resolving = false;
        await services.telegramClient.sendMessage(
          pending.uncertain
            ? t("permission.reject_uncertain", { id: token, error: redactSecrets(String(error)) })
            : t("permission.reject_failed", { id: token, error: redactSecrets(String(error)) }),
        );
        services.logger.error("[telegram-notify] Error rechazando grupo de permisos:", error);
        return false;
      }
    }

    const successful: string[] = [];
    const alreadySettled: string[] = [];
    const failed: Array<{ requestID: string; error: string }> = [];

    // "once" y "always" se aplican por requestID. "always" puede guardar una
    // regla que auto-resuelva otros permisos coincidentes de la misma sesión;
    // por eso comprobamos cada ID antes de intentar responderlo.
    for (const requestID of [...pending.requestIDs]) {
      if (typeof services.ctx?.permission?.get === "function") {
        try {
          const fetchedResult = await withTimeout(
            services.ctx.permission.get({ sessionID: pending.sessionID, requestID }),
            CONFIG.PERMISSION_TIMEOUT_MS,
            "permission.get",
          );
          const fetched = asObject(fetchedResult);
          if (!fetchedResult || Object.keys(fetched).length === 0) {
            alreadySettled.push(requestID);
            continue;
          }
          const fetchedID = extractRequestID(fetched);
          const fetchedSessionID = firstString(fetched.sessionID, fetched.sessionId);
          if (fetchedID !== requestID || fetchedSessionID !== pending.sessionID) {
            failed.push({
              requestID,
              error:
                t("permission.auto.get_mismatch"),
            });
            continue;
          }
        } catch (error) {
          if (isPermissionNotFound(error)) {
            alreadySettled.push(requestID);
          } else {
            services.logger.error(
              `No se pudo verificar el permiso ${requestID} de ${pending.sessionID}:`,
              error,
            );
            failed.push({ requestID, error: redactSecrets(String(error)) });
          }
          continue;
        }
      }

      try {
        await withTimeout(
          services.ctx.permission.reply({ sessionID: pending.sessionID, requestID, decision }),
          CONFIG.PERMISSION_TIMEOUT_MS,
          "permission.reply",
        );
        successful.push(requestID);
      } catch (error) {
        if (isPermissionNotFound(error)) {
          // Puede haber sido resuelto desde otra interfaz o por una regla
          // "always" aplicada a una solicitud coincidente. No afirmamos qué
          // decisión la resolvió si no tenemos el evento de confirmación.
          alreadySettled.push(requestID);
        } else {
          const errorText = redactSecrets(String(error));
          if (/permission\.reply timeout/i.test(errorText)) {
            // Promise.race no cancela la operación original. No permitir un
            // segundo reply, ni siquiera para otros IDs del mismo grupo,
            // hasta que el operador compruebe el estado real.
            pending.uncertain = true;
            failed.push({
              requestID,
              error: `resultado incierto por timeout; no reintentar desde Telegram (${errorText})`,
            });
            const currentIndex = pending.requestIDs.indexOf(requestID);
            if (currentIndex >= 0) {
              for (const remainingID of pending.requestIDs.slice(currentIndex + 1)) {
                failed.push({
                  requestID: remainingID,
                  error:
                    t("permission.auto.reply_uncertain"),
                });
              }
            }
            services.logger.error(
              `[telegram-notify] Error ctx.permission.reply (${pending.sessionID}/${requestID}):`,
              error,
            );
            break;
          }
          failed.push({ requestID, error: errorText });
          services.logger.error(
            `[telegram-notify] Error ctx.permission.reply (${pending.sessionID}/${requestID}):`,
            error,
          );
        }
      }
    }

    const resolvedIDs = [...successful, ...alreadySettled];
    for (const requestID of resolvedIDs) {
      services.permissionCardTokenByRequest.delete(`${pending.sessionID}:${requestID}`);
    }

    if (failed.length === 0) {
      const successfulSet = new Set(successful);
      const detailIDs: string[] = [];
      for (const detail of pending.details) {
        await services.auditLog?.record?.({
          kind: "manual-approved",
          sessionID: pending.sessionID,
          requestID: detail.requestID,
          action: detail.action,
          commandHash: detail.commandHash,
          capabilities: detail.capabilities,
          recommendation: `${detail.recommendation.decision}/${detail.recommendation.risk}`,
          localDecision: `${detail.recommendation.decision}/${detail.recommendation.risk}`,
          localReason: detail.recommendation.reason,
          localReasonCode: detail.recommendation.code,
          localReasonParams: detail.recommendation.params,
          summary: permissionAudit.summary(detail),
          llmModel: detail.llmModel || services.autoApproval?.modelLabel?.(),
          llmDecision: detail.llmDecision,
          llmReason: detail.llmReason,
          llmConfidence: detail.llmConfidence,
          llmCapabilities: detail.llmCapabilities,
          reason: t("permission.audit.manual_decision", { decision }),
        });
        if (successfulSet.has(detail.requestID)) {
          services.permissionReport?.recordDecision?.(
            pending.sessionID,
            detail.requestID,
            "manual-approved",
            t("permission.audit.manual_decision", { decision }),
          );
          const auditID = permissionAudit.record("manual-approved", pending, detail);
          storeDecidedSnapshot(auditID, pending, decision, detail);
          if (auditID) detailIDs.push(auditID);
        } else if (alreadySettled.includes(detail.requestID)) {
          services.permissionReport?.recordDecision?.(
            pending.sessionID,
            detail.requestID,
            "already-settled",
            "ya no estaba pendiente en OpenCode",
          );
        }
      }
      const decisionCard = services.notifications.permissionDecision(
        pending,
        decision,
        true,
        cardContext(pending.sessionID),
        Date.now() - pending.createdAt,
        detailIDs,
        { canAnalyze: Boolean(services.llmAnalysis?.canAnalyze?.()) },
      );
      const note =
        alreadySettled.length > 0
          ? `\n${t("permission.already_settled_note", { count: alreadySettled.length })}`
          : "";
      const text = `${decisionCard.text}${note}`;
      const edited =
        services.channel.capabilities.edit && pending.messageID
          ? await services.channel.edit(String(pending.messageID), {
              ...decisionCard,
              text,
            })
          : { ok: false };
      if (!edited.ok) {
        await services.channel.send({ ...decisionCard, text });
      }
      removePendingPermission(token);
      return true;
    }

    // Conservamos únicamente los IDs cuya respuesta no fue confirmada. Así,
    // /pending y los botones permiten reintentar sin repetir los ya aceptados.
    pending.requestIDs = failed.map((item) => item.requestID);
    const failedIDs = new Set(pending.requestIDs);
    pending.details = pending.details.filter((item) => failedIDs.has(item.requestID));
    pending.summary = pending.details.map((item) => item.summary).join("\n");
    pending.resolving = false;
    await services.telegramClient.sendMessage(
      t("permission.partial", {
      id: token,
      ok: successful.length,
      settled: alreadySettled.length,
      failed: failed.length,
      details:
        failed.map((item) => `• ${item.requestID}: ${item.error}`).join("\n") +
        "\n\n" +
        (pending.uncertain
          ? t("permission.uncertain_no_buttons")
          : t("permission.retry_pending")),
    })
    );
    return false;
  }

  function permissionRetryDelay(attempts: number): number {
    return Math.min(5000 * Math.pow(2, Math.max(0, attempts - 1)), 60000);
  }

  function schedulePermissionRetry(token: string, delayMs = 5000): void {
    if (services.isShuttingDown || services.abortController.signal.aborted) return;
    pruneExpiredPermissions();
    const pending = services.pendingPermissionCardsByToken.get(token);
    if (!pending || pending.sent) return;
    if (Date.now() - pending.createdAt > CONFIG.PENDING_PERMISSION_TTL_MS) {
      removePendingPermission(token);
      return;
    }
    if (pending.sendAttempts >= CONFIG.PERMISSION_SEND_MAX_ATTEMPTS) {
      const attempts = pending.sendAttempts;
      // Se retira el grupo para que una reconciliación posterior pueda volver
      // a notificar el permiso si Telegram se recupera. services.permissionCardTokenByRequest no
      // debe quedar apuntando a una tarjeta que nunca se entregó.
      removePendingPermission(token);
      services.logger.error(
        `[telegram-notify] Se agotaron los ${attempts} intentos de entrega del permiso ${token}.`,
      );
      void services.telegramClient
        .sendMessage(
          t("permission.delivery_failed", { id: token, attempts }),
        )
        .catch((error: unknown) =>
          services.logger.warn("[telegram-notify] No se pudo avisar del fallo de entrega:", error),
        );
      return;
    }
    if (pending.flushTimer) clearTimeout(pending.flushTimer);
    pending.flushTimer = setTimeout(() => {
      pending.flushTimer = null;
      if (services.isShuttingDown || services.abortController.signal.aborted) return;
      void deliverPermissionCard(token).catch((error) => {
        services.logger.error("[telegram-notify] Error reintentando el grupo de permisos:", error);
        const current = services.pendingPermissionCardsByToken.get(token);
        if (current) {
          current.sending = false;
          schedulePermissionRetry(token, permissionRetryDelay(current.sendAttempts));
        }
      });
    }, delayMs);
  }

  async function deliverPermissionCard(token: string): Promise<void> {
    if (services.isShuttingDown || services.abortController.signal.aborted) return;
    const pending = services.pendingPermissionCardsByToken.get(token);
    if (!pending || pending.sent || pending.sending || pending.resolving) return;
    pruneExpiredPermissions();
    if (Date.now() - pending.createdAt > CONFIG.PENDING_PERMISSION_TTL_MS) {
      removePendingPermission(token);
      return;
    }
    if (pending.autoEvaluations > 0) return;
    if (!services.isTelegramReady) {
      // Todavía no se ha validado el bot (o el arranque sigue reintentando).
      // No marcar la tarjeta como enviada: se reintenta sin perder el permiso.
      if (!services.telegramBootstrapFailedPermanently) schedulePermissionRetry(token, 3000);
      return;
    }
    if (pending.sendAttempts >= CONFIG.PERMISSION_SEND_MAX_ATTEMPTS) {
      schedulePermissionRetry(token, 5000);
      return;
    }
    pending.sendAttempts += 1;
    pending.sending = true;
    pending.flushTimer = null;
    const state = services.getOrCreateSessionState(pending.sessionID);

    try {
      // Última reconciliación contra la lista oficial antes de publicar la
      // tarjeta. Puede recuperar permisos que OpenCode ya creó pero cuyo evento
      // todavía no había llegado al consumidor del stream.
      if (pending.sourceMessageID && typeof services.ctx?.permission?.list === "function") {
        try {
          const listed: any = await withTimeout(
            services.ctx.permission.list({ sessionID: pending.sessionID }),
            CONFIG.RECONCILE_TIMEOUT_MS,
            "permission.list",
          );
          if (services.isShuttingDown || services.abortController.signal.aborted) return;
          const entries = toItems(listed);
          // La lista se consulta con await: el grupo pudo resolverse mientras
          // tanto. No añadir IDs a un grupo ya retirado.
          if (services.pendingPermissionCardsByToken.get(token) !== pending) return;
          for (const entry of entries) {
            const request = asObject(entry?.permission ?? entry?.request ?? entry);
            const requestID = extractRequestID(request) || extractRequestID(entry);
            const requestSessionID = firstString(
              request?.sessionID,
              request?.sessionId,
              pending.sessionID,
            );
            const requestAction = firstString(request?.action, request?.permission, "unknown");
            if (
              !requestID ||
              requestSessionID !== pending.sessionID ||
              requestAction !== pending.action ||
              permissionSourceMessageID(request) !== pending.sourceMessageID ||
              services.permissionCardTokenByRequest.has(`${pending.sessionID}:${requestID}`)
            )
              continue;

            const requestSave = formatPermissionSavePatterns(request?.save);
            pending.alwaysSafe = pending.alwaysSafe && requestSave.safeForAlways;
            if (!pending.requestIDs.includes(requestID)) {
              const detail = await buildPendingDetail(request, requestID, pending.sessionID);
              pending.requestIDs.push(requestID);
              pending.details.push(detail);
              if (detail.llmStatus === "pending") pending.autoEvaluations += 1;
              refreshPendingSummary(pending);
              services.permissionCardTokenByRequest.set(`${pending.sessionID}:${requestID}`, token);
            }
          }

          startAutoEvaluations(pending);
          if (pending.autoEvaluations > 0) {
            pending.sending = false;
            return;
          }
        } catch (error) {
          services.logger.error(
            `[telegram-notify] No se pudo reconciliar la lista de permisos del grupo ${token}:`,
            error,
          );
        }
      }

      if (services.isShuttingDown || services.abortController.signal.aborted) return;
      if (
        services.pendingPermissionCardsByToken.get(token) !== pending ||
        pending.requestIDs.length === 0
      )
        return;
      // Congelamos el conjunto justo antes de construir el mensaje. Desde aquí,
      // permisos tardíos del mismo source.messageID abrirán otro grupo y no se
      // mezclarán con una tarjeta cuyo contenido ya se está enviando.
      if (
        pending.groupKey &&
        services.permissionCardTokenByGroupKey.get(pending.groupKey) === token
      ) {
        services.permissionCardTokenByGroupKey.delete(pending.groupKey);
      }

      const deliveryRequestIDs = pending.requestIDs.slice();
      // Si OpenCode resolvió el permiso desde otra interfaz mientras se
      // preparaba la tarjeta, no publicamos botones obsoletos.
      const changedDuringDelivery =
        pending.requestIDs.length !== deliveryRequestIDs.length ||
        deliveryRequestIDs.some((id) => !pending.requestIDs.includes(id));
      if (
        services.pendingPermissionCardsByToken.get(token) !== pending ||
        pending.requestIDs.length === 0 ||
        changedDuringDelivery
      ) {
        await services.telegramClient.sendMessage(
          t("permission.set_changed"),
        );
        if (
          services.pendingPermissionCardsByToken.get(token) === pending &&
          pending.requestIDs.length > 0
        ) {
          schedulePermissionRetry(token, 1500);
        }
        return;
      }

      const interactive = CONFIG.ENABLE_TWO_WAY_CHAT && !pending.uncertain;
      const hasAdvisory = pending.details.some(
        (item) => item.llmStatus === "ok" || item.llmStatus === "failed",
      );
      const card = services.notifications.permissionCard(pending, cardContext(pending.sessionID), {
        alwaysSafe: pending.alwaysSafe,
        canAnalyze: Boolean(services.llmAnalysis?.canAnalyze?.()),
        interactive,
        hasAdvisory,
      });

      const sendResult = await sendNotification(card, { critical: true });
      if (sendResult.ok) {
        pending.sent = true;
        pending.messageID = sendResult.messageId || undefined;
        services.logger.debug(
          `[telegram-notify] Tarjeta de permiso ${token} entregada (${pending.requestIDs.length} solicitud(es), sesión ${state.sessionID}).`,
        );
        if (!interactive) {
          // Sin polling no se pueden recibir decisiones: la tarjeta es solo
          // informativa y no necesita reintentos adicionales.
          pending.sending = false;
        }
      } else {
        services.logger.error(
          `[telegram-notify] No se pudo enviar la tarjeta del permiso ${token} (sesión ${state.sessionID}); se reintentará.`,
        );
        schedulePermissionRetry(token, permissionRetryDelay(pending.sendAttempts));
      }
    } catch (error) {
      services.logger.error(`[telegram-notify] Error enviando el grupo de permisos ${token}:`, error);
      schedulePermissionRetry(token, permissionRetryDelay(pending.sendAttempts));
    } finally {
      if (services.pendingPermissionCardsByToken.get(token) === pending) pending.sending = false;
    }
  }

  async function announceNormalizedPermission(request: PermissionRequest): Promise<void> {
    await announcePendingPermission(
      {
        id: request.requestID,
        requestID: request.requestID,
        sessionID: request.sessionID,
        action: request.action,
        permission: request.permission,
        tool: request.tool,
        type: request.type,
        resources: request.resources,
        pattern: request.pattern,
        command: request.command,
        cwd: request.cwd,
        workdir: request.workdir,
        metadata: request.metadata,
        input: request.input,
        save: request.save,
        source: request.source,
        title: request.title,
        description: request.description,
        message: request.message,
      },
      request.sessionID,
    );
  }

  async function announcePendingPermissionInternal(data: any, sessionID: string): Promise<void> {
    if (
      services.isShuttingDown ||
      services.abortController.signal.aborted ||
      services.telegramBootstrapFailedPermanently
    )
      return;
    if (
      sessionID &&
      CONFIG.ENFORCE_WORKSPACE_ISOLATION &&
      !(await services.sessionWorkspace.isAllowed(sessionID))
    )
      return;
    pruneExpiredPermissions();
    let canonical = asObject(data?.permission ?? data?.request ?? data);
    let requestID = extractRequestID(canonical) || extractRequestID(data);

    // Si el evento no transporta un requestID identificable, consultamos el
    // endpoint público del dominio. Solo aceptamos una única coincidencia.
    if (
      (!requestID || !sessionID) &&
      sessionID &&
      typeof services.ctx?.permission?.list === "function"
    ) {
      try {
        const listResult: any = await withTimeout(
          services.ctx.permission.list({ sessionID }),
          CONFIG.RECONCILE_TIMEOUT_MS,
          "permission.list",
        );
        if (services.isShuttingDown || services.abortController.signal.aborted) return;
        const entries = Array.isArray(listResult)
          ? listResult
          : Array.isArray(listResult?.items)
            ? listResult.items
            : Array.isArray(listResult?.data?.items)
              ? listResult.data.items
              : Array.isArray(listResult?.data)
                ? listResult.data
                : [];
        const candidates = entries.filter((entry: any) => {
          const id = extractRequestID(entry);
          return Boolean(id) && (!requestID || id === requestID);
        });
        if (candidates.length === 1) {
          canonical = candidates[0];
          requestID = extractRequestID(canonical);
        }
      } catch (error) {
        services.logger.error(
          `[telegram-notify] No se pudieron consultar permisos pendientes de ${sessionID}:`,
          error,
        );
      }
    }

    // V2 también expone permission.get. Si el evento viene reducido, pedimos
    // el objeto canónico por la pareja exacta sessionID/requestID y solo lo
    // aceptamos si ambos identificadores coinciden; esto puede recuperar
    // source.messageID y mejorar la agrupación sin inferir procedencias.
    if (sessionID && requestID && typeof services.ctx?.permission?.get === "function") {
      try {
        const fetchedResult = await withTimeout(
          services.ctx.permission.get({ sessionID, requestID }),
          CONFIG.PERMISSION_TIMEOUT_MS,
          "permission.get",
        );
        if (services.isShuttingDown || services.abortController.signal.aborted) return;
        const fetched = asObject(fetchedResult);
        const fetchedID = extractRequestID(fetched);
        const fetchedSessionID = firstString(fetched?.sessionID, fetched?.sessionId);
        if (fetchedID === requestID && fetchedSessionID === sessionID) {
          canonical = fetched;
        } else {
          services.logger.warn(
            `[telegram-notify] permission.get devolvió datos que no coinciden con ${sessionID}/${requestID}; se conserva el evento original.`,
          );
        }
      } catch (error) {
        // El evento original sigue siendo válido; el fallo de enriquecimiento
        // no autoriza a sustituir IDs. Pero si OpenCode confirma que la
        // solicitud ya no existe, no se publica una tarjeta obsoleta.
        if (isPermissionNotFound(error)) return;
        services.logger.warn(`[telegram-notify] No se pudo enriquecer el permiso ${requestID}:`, error);
      }
    }

    const descriptor = permissionRequests.describeDetails(canonical, sessionID);
    const intent = t("permission.intent.generic", {
      action: descriptor.action || t("permission.action"),
    });
    const savePatterns = formatPermissionSavePatterns(canonical?.save);
    if (!sessionID || !requestID) {
      await services.telegramClient.sendMessage(
        `${t("permission.no_session_title")}\n${t("common.session")}: ${sessionID}\n\n🔧 ${intent}\n\n${t("permission.no_session_body")}`,
      );
      return;
    }

    const requestKey = `${sessionID}:${requestID}`;
    if (services.permissionCardTokenByRequest.has(requestKey)) {
      services.logger.debug(
        `[telegram-notify] Permiso ${requestID} ignorado: ya está registrado en esta sesión.`,
      );
      return; // evento repetido / actualización del mismo permiso
    }
    services.logger.debug(
      `[telegram-notify] Permiso ${requestID} recibido para ${sessionID}; preparando tarjeta.`,
    );

    const sourceMessageID = permissionSourceMessageID(canonical);
    const action = firstString(canonical?.action, canonical?.permission, "unknown");
    // Sin source.messageID no hay prueba suficiente de que dos permisos
    // pertenezcan al mismo turno: se notifican como grupos independientes.
    const groupKey = sourceMessageID ? `${sessionID}:${sourceMessageID}:${action}` : "";

    let pending: PendingPermission | undefined;
    if (groupKey) {
      const existingToken = services.permissionCardTokenByGroupKey.get(groupKey);
      const existing = existingToken
        ? services.pendingPermissionCardsByToken.get(existingToken)
        : undefined;
      if (existing && !existing.sent && !existing.sending && !existing.resolving)
        pending = existing;
    }

    if (!pending) {
      const token = randomBytes(8).toString("hex");
      pending = {
        token,
        sessionID,
        requestIDs: [],
        details: [],
        summary: "",
        createdAt: Date.now(),
        sourceMessageID,
        action,
        groupKey,
        flushTimer: null,
        resolving: false,
        sent: false,
        sending: false,
        sendAttempts: 0,
        alwaysSafe: true,
        uncertain: false,
        autoEvaluations: 0,
      };
      services.pendingPermissionCardsByToken.set(token, pending);
      if (groupKey) services.permissionCardTokenByGroupKey.set(groupKey, token);
    }

    pending.alwaysSafe = pending.alwaysSafe && savePatterns.safeForAlways;
    if (!pending.requestIDs.includes(requestID)) {
      try {
        const detail = await buildPendingDetail(canonical, requestID, sessionID);
        pending.requestIDs.push(requestID);
        pending.details.push(detail);
        if (detail.llmStatus === "pending") pending.autoEvaluations += 1;
        refreshPendingSummary(pending);
        services.permissionCardTokenByRequest.set(requestKey, pending.token);
      } catch (error) {
        // No dejar un grupo vacío si el análisis falla: el wrapper enviará una
        // tarjeta mínima y el permiso seguirá siendo accionable.
        if (pending.requestIDs.length === 0) removePendingPermission(pending.token);
        throw error;
      }
    }

    if (services.isShuttingDown || services.abortController.signal.aborted) return;
    startAutoEvaluations(pending);
    if (pending.autoEvaluations === 0) {
      scheduleCardDelivery(pending.token, CONFIG.PERMISSION_GROUP_WINDOW_MS);
    }
  }

  /**
   * Respaldo para que un fallo al construir el análisis no pierda el permiso.
   * Se crea una tarjeta mínima con los datos verificables del evento y se
   * mantiene la decisión en manos del usuario.
   */
  async function announcePermissionFallback(
    data: any,
    sessionID: string,
    error: unknown,
  ): Promise<void> {
    try {
      const canonical = asObject(data?.permission ?? data?.request ?? data);
      const requestID = extractRequestID(canonical) || extractRequestID(data);
      if (!sessionID || !requestID) {
        await services.telegramClient.sendMessage(
          t("permission.fallback_unidentified", {
            detail: redactSecrets(String(error)),
          }),
        );
        return;
      }
      const requestKey = `${sessionID}:${requestID}`;
      if (services.permissionCardTokenByRequest.has(requestKey)) return;
      const descriptor = permissionRequests.describeDetails(canonical, sessionID);
      const token = randomBytes(8).toString("hex");
      const summary = descriptor.summary || `[${descriptor.action}] permiso`;
      const detail: PendingPermissionDetail = {
        requestID,
        baseSummary: summary,
        analysisSummary: summary,
        summary: t("permission.auto.analysis_failed_summary", { summary }),
        recommendation: {
          decision: "once",
          risk: "alto",
          reason: t("permission.auto.analysis_unavailable"),
          code: "unknown",
          params: { detail: t("permission.auto.analysis_unavailable") },
          signals: [],
        },
        capabilities: ["unknown"],
        reasonCodes: ["unknown"],
        action: descriptor.action,
        command: descriptor.command,
        commandForAnalysis: redactForAnalysis(descriptor.command),
        commandHash: createHash("sha256")
          .update(redactForAnalysis(descriptor.command))
          .digest("hex"),
        intent: descriptor.action || t("permission.action"),
        cwd: descriptor.cwd || undefined,
        cwdEffective: descriptor.cwd || services.workspaceRoot,
        cwdSource: descriptor.cwd ? "event" : "workspace-fallback",
        integrity: {
          hasCommand: Boolean(descriptor.command),
          truncated: descriptor.truncated,
          analysisSafe: false,
        },
        autoStatus: "inactive",
        autoReason: t("permission.auto.analysis_unavailable"),
        llmStatus: "none",
      };
      const pending: PendingPermission = {
        token,
        sessionID,
        requestIDs: [requestID],
        details: [detail],
        summary: detail.summary,
        createdAt: Date.now(),
        sourceMessageID: permissionSourceMessageID(canonical),
        action: firstString(canonical?.action, canonical?.permission, "unknown"),
        groupKey: "",
        flushTimer: null,
        resolving: false,
        sent: false,
        sending: false,
        sendAttempts: 0,
        alwaysSafe: false,
        uncertain: false,
        autoEvaluations: 0,
      };
      services.pendingPermissionCardsByToken.set(token, pending);
      services.permissionCardTokenByRequest.set(requestKey, token);
      services.permissionReport?.recordRequest?.(sessionID, detail, {
        workspaceRoot: services.workspaceRoot,
        safeRoots: services.safeRoots || [],
        toolchainRoots: services.toolchainRoots || [],
      });
      services.logger.error(
        `[telegram-notify] Permiso ${requestID} de ${sessionID} mostrado con análisis mínimo tras un error:`,
        error,
      );
      scheduleCardDelivery(token, 0);
    } catch (fallbackError) {
      services.logger.error(
        "[telegram-notify] No se pudo mostrar el permiso de respaldo:",
        fallbackError,
      );
      try {
        await services.telegramClient.sendMessage(
          t("permission.fallback_unprepared"),
        );
      } catch {
        // Sin transporte disponible no hay más acciones seguras.
      }
    }
  }

  async function announcePendingPermission(data: any, sessionID: string): Promise<void> {
    try {
      await announcePendingPermissionInternal(data, sessionID);
    } catch (error) {
      await announcePermissionFallback(data, sessionID, error);
    }
  }

  function resolvePermission(token: string): PendingPermission | null {
    const pending = services.pendingPermissionCardsByToken.get(token);
    if (pending) return pending;
    return decidedSnapshotAsPending(token);
  }

  function pendingForDetails(token: string, callbackID?: string): PendingPermission | null {
    const pending = resolvePermission(token);
    if (pending) return pending;
    if (callbackID) {
      void services.telegramClient.answerCallback(callbackID, t("common.expired"));
    }
    return null;
  }

  async function sendDetails(token: string, callbackID?: string): Promise<void> {
    pruneExpiredPermissions();
    const pending = pendingForDetails(token, callbackID);
    if (!pending) return;
    if (callbackID)
      await services.telegramClient.answerCallback(callbackID, t("callback.showing_details"));
    const isPending = services.pendingPermissionCardsByToken.has(token);
    const hasAdvisory = pending.details.some(
      (item) => item.llmStatus === "ok" || item.llmStatus === "failed",
    );
    const card = services.notifications.permissionDetails(pending, cardContext(pending.sessionID), {
      // El análisis manual sigue disponible sobre el snapshot decidido hasta
      // que empiece otra petición o se reinicie el plugin.
      canAnalyze: Boolean(services.llmAnalysis?.canAnalyze?.()),
      hasAdvisory,
      decided: !isPending,
    });
    await services.channel.send(card);
  }

  async function sendCommandView(token: string, index: number, callbackID?: string): Promise<void> {
    pruneExpiredPermissions();
    const pending = pendingForDetails(token, callbackID);
    if (!pending) return;
    const card = services.notifications.permissionCommand(
      pending,
      index,
      cardContext(pending.sessionID),
      {
        canAnalyze: Boolean(services.llmAnalysis?.canAnalyze?.()),
      },
    );
    if (!card) {
      if (callbackID) await services.telegramClient.answerCallback(callbackID, t("common.expired"));
      return;
    }
    if (callbackID)
      await services.telegramClient.answerCallback(callbackID, t("callback.showing_details"));
    await services.channel.send(card);
  }

  async function sendLocalAnalysis(token: string, index: number, callbackID?: string): Promise<void> {
    pruneExpiredPermissions();
    const pending = pendingForDetails(token, callbackID);
    if (!pending) return;
    const card = services.notifications.permissionLocal(pending, index, cardContext(pending.sessionID));
    if (!card) {
      if (callbackID) await services.telegramClient.answerCallback(callbackID, t("common.expired"));
      return;
    }
    if (callbackID)
      await services.telegramClient.answerCallback(callbackID, t("callback.showing_details"));
    await services.channel.send(card);
  }

  async function sendLlmAnalysis(token: string, index: number, callbackID?: string): Promise<void> {
    pruneExpiredPermissions();
    const pending = pendingForDetails(token, callbackID);
    if (!pending) return;
    const card = services.notifications.permissionLlm(pending, index, cardContext(pending.sessionID));
    if (!card) {
      if (callbackID) await services.telegramClient.answerCallback(callbackID, t("common.expired"));
      return;
    }
    if (callbackID)
      await services.telegramClient.answerCallback(callbackID, t("callback.showing_details"));
    await services.channel.send(card);
  }

  async function sendInbox(callbackID?: string): Promise<void> {
    pruneExpiredPermissions();
    const pendings = [...services.pendingPermissionCardsByToken.values()];
    if (!pendings.length) {
      if (callbackID)
        await services.telegramClient.answerCallback(callbackID, t("permission.inbox_empty"));
      await services.telegramClient.sendMessage(t("permission.inbox_empty"));
      return;
    }
    if (callbackID) await services.telegramClient.answerCallback(callbackID, t("common.refresh"));
    const inbox = services.notifications.permissionInbox(pendings, {
      interactive: CONFIG.ENABLE_TWO_WAY_CHAT,
      project: services.projectName,
    });
    await services.channel.send(inbox);
  }

  return {
    resolveSessionRoot,
    pruneToolInputs,
    setToolInput,
    describePermissionRequest: permissionRequests.describe,
    permissionButtons,
    removePendingPermission,
    pruneExpiredPermissions,
    permissionSourceMessageID,
    isPermissionNotFound,
    submitPermissionDecision,
    permissionRetryDelay,
    schedulePermissionRetry,
    scheduleCardDelivery,
    deliverPermissionCard,
    announcePendingPermission,
    announceNormalizedPermission,
    sendDetails,
    sendCommandView,
    sendLocalAnalysis,
    sendLlmAnalysis,
    sendInbox,
    resolvePermission,
  };
}
