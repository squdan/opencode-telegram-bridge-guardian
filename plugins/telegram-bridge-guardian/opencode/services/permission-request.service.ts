/*
 * Normalización y recomendación inicial de solicitudes de permiso.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Este módulo no conoce Telegram ni tarjetas: recibe el evento canónico,
 * extrae campos seguros y calcula la recomendación determinista.
 */
import { CONFIG } from "../../shared/config";
import { t } from "../../shared/i18n/index";
import { redactSecrets } from "../../shared/redaction";
import { asObject, firstString, truncateText } from "../../shared/text";
import { formatPermissionSavePatterns } from "../formatting/permission-patterns";
import type { CapabilityAnalysis } from "../policy/capabilities";
import {
  analyzePermission,
  applySavePatternPolicy,
  type PermissionRecommendation,
} from "../policy/permission-risk";
import type { ProjectScripts } from "./project-scripts.service";

export type PermissionRequestDescriptor = {
  action: string;
  resources: string[];
  command: string;
  cwd: string;
  summary: string;
  rawDetail: string;
  provenance: string;
  truncated: boolean;
};

export type PermissionRequestContext = {
  workspaceRoot: string;
  safeRoots: readonly string[];
  toolchainRoots: readonly string[];
  capturedInputs: Map<string, { input: Record<string, string> }>;
  resolveSessionRoot: (sessionID: string) => Promise<string>;
  projectScriptsFor: (start?: string) => ProjectScripts;
  platform: string;
};

export function createPermissionRequestService(context: PermissionRequestContext) {
  function extractAction(request: any, data: any): string {
    return (
      firstString(
        request?.action,
        request?.permission,
        request?.tool,
        request?.type,
        data?.action,
        data?.permission,
        data?.tool,
      ) || t("permission.action_unidentified")
    );
  }

  function extractResources(request: any, data: any, action = ""): string[] {
    const candidates = [request?.resources, data?.resources];
    for (const candidate of candidates) {
      if (Array.isArray(candidate)) {
        return candidate.map((value: unknown) => String(value)).filter(Boolean);
      }
    }
    const shellAction = [
      "bash",
      "shell",
      "execute",
      "exec",
      "run",
      "command",
      "terminal",
    ].includes(String(action || "").trim().toLowerCase());
    if (shellAction) return [];
    if (typeof request?.pattern === "string") return [request.pattern];
    if (typeof data?.pattern === "string") return [data.pattern];
    return [];
  }

  function describeDetails(data: any, sessionID = ""): PermissionRequestDescriptor {
    const request = asObject(data?.permission ?? data?.request ?? data);
    const action = extractAction(request, data);
    const resources = extractResources(request, data, action);
    const source = asObject(request?.source ?? data?.source);
    const sourceID = firstString(source?.id, source?.toolCallID, source?.toolCallId);
    const captured =
      sourceID && sessionID
        ? context.capturedInputs.get(`${sessionID}:${sourceID}`)
        : undefined;
    const capturedInput = asObject(captured?.input);
    const directCommand = firstString(
      request?.command,
      request?.metadata?.command,
      request?.input?.command,
      data?.command,
      data?.metadata?.command,
      data?.input?.command,
      data?.toolInput?.command,
      data?.args?.command,
    );
    const command = directCommand || firstString(capturedInput?.command, capturedInput?.cmd);
    const cwd = firstString(
      request?.cwd,
      request?.workdir,
      request?.directory,
      request?.root,
      request?.workspace,
      request?.metadata?.cwd,
      request?.metadata?.workdir,
      request?.metadata?.directory,
      request?.input?.cwd,
      request?.input?.workdir,
      request?.input?.directory,
      data?.cwd,
      data?.workdir,
      data?.directory,
      data?.root,
      data?.workspace,
      data?.args?.cwd,
      data?.args?.workdir,
      data?.args?.directory,
      data?.toolInput?.cwd,
      data?.toolInput?.workdir,
      data?.toolInput?.directory,
      capturedInput?.cwd,
      capturedInput?.workdir,
      capturedInput?.directory,
      capturedInput?.root,
    );

    const capturedDetails = Object.entries(capturedInput)
      .filter(([, value]) => typeof value === "string" && value)
      .map(([key, value]) => `${key}: ${value}`)
      .join(" | ");
    const detail =
      command ||
      capturedDetails ||
      resources.join(" | ") ||
      firstString(
        request?.message,
        request?.title,
        request?.description,
        request?.metadata?.description,
        request?.metadata?.reason,
        data?.message,
        data?.title,
        data?.description,
        data?.reason,
      );
    const provenance =
      command || capturedDetails ? "" : " (detalle de comando no disponible en el evento)";
    const truncated = detail.length > CONFIG.PERMISSION_DETAIL_MAX_CHARS;
    const summary = !detail
      ? redactSecrets(
          t("permission.no_event_detail", { action, provenance }),
        )
      : redactSecrets(
          `[${action}] ${truncateText(redactSecrets(detail), CONFIG.PERMISSION_DETAIL_MAX_CHARS)}${provenance}`,
        );
    return {
      action,
      resources,
      command,
      cwd,
      summary,
      rawDetail: detail,
      provenance,
      truncated,
    };
  }

  function describe(data: any, sessionID = ""): string {
    return describeDetails(data, sessionID).summary;
  }

  async function recommend(
    descriptor: Pick<PermissionRequestDescriptor, "action" | "resources" | "command" | "cwd">,
    sessionID: string,
    savePatterns: ReturnType<typeof formatPermissionSavePatterns>,
    explicitWorkspaceRoot?: string,
  ): Promise<{
    recommendation: PermissionRecommendation;
    analysis: CapabilityAnalysis;
    workspaceRoot: string;
  }> {
    const sessionRoot = explicitWorkspaceRoot ?? (await context.resolveSessionRoot(sessionID));
    const workspaceRoot = sessionRoot || context.workspaceRoot;
    const project = context.projectScriptsFor(descriptor.cwd || workspaceRoot);
    const combined = analyzePermission({
      action: descriptor.action,
      resources: descriptor.resources,
      command: descriptor.command,
      savePatterns: savePatterns.patterns,
      hasExplicitSavePatterns: savePatterns.hasExplicitPatterns,
      savePatternsSafe: savePatterns.safeForAlways,
      workspaceRoot,
      safeRoots: context.safeRoots,
      toolchainRoots: context.toolchainRoots,
      projectScripts: project.scripts,
      projectScriptsKnown: project.known,
      cwd: descriptor.cwd,
      platform: context.platform,
    });
    return {
      recommendation: applySavePatternPolicy(combined.recommendation, {
        hasExplicitSavePatterns: savePatterns.hasExplicitPatterns,
        savePatternsSafe: savePatterns.safeForAlways,
      }),
      analysis: combined.analysis,
      workspaceRoot,
    };
  }

  return { extractAction, extractResources, describeDetails, describe, recommend };
}

export type PermissionRequestService = ReturnType<typeof createPermissionRequestService>;
