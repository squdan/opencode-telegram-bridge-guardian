/*
 * Informe de permisos al cerrar un run.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Extrae de `session-tree.service.ts` la escritura del informe y el aviso
 * independiente. El servicio no conoce el árbol: recibe la lista de sesiones ya
 * calculada por el llamador.
 */
import type { PluginServices } from "../../kernel/plugin-services";
import type { RunReportStatus, RunState } from "../types";

export function createRunReportService(
  services: PluginServices,
  collectTreeSessionIDs: (rootID: string) => Set<string>,
) {
  async function flush(
    run: RunState,
    outcome: string,
    tree?: Set<string>,
  ): Promise<RunReportStatus> {
    if (run.reportFlushed) return run.reportStatus ?? { status: "disabled" };
    run.reportFlushed = true;
    if (!services.permissionReport?.isEnabled?.()) {
      run.reportStatus = { status: "disabled" };
      return run.reportStatus;
    }
    const sessionIDs = new Set<string>(tree || collectTreeSessionIDs(run.rootID));
    sessionIDs.add(run.rootID);
    const root = services.sessionStatesByID.get(run.rootID);
    const result = services.permissionReport.flushRun({
      rootSessionID: run.rootID,
      sessionIDs: [...sessionIDs],
      outcome,
      project: root?.projectLabel || services.projectName,
      branch: root?.branchName || services.currentGitBranch,
      model: run.finalModel || root?.modelName || "",
      agent: services.displayAgent(run.finalAgent || root?.agentName || ""),
      title: run.finalTitle || root?.title || "",
      startedAt: run.startedAt,
      completedAt: run.completedAt || Date.now(),
    });
    if (!result.ok) {
      services.logger.warn(
        `[telegram-notify] Informe de permisos no generado para ${run.rootID}: ${result.error}`,
      );
      run.reportStatus = { status: "error", error: result.error };
      return run.reportStatus;
    }
    if (result.status !== "written") {
      if (result.status === "skipped") {
        services.logger.debug(
          `[telegram-notify] Informe de permisos omitido para ${run.rootID}: sin solicitudes.`,
        );
      }
      run.reportStatus = { status: "disabled" };
      return run.reportStatus;
    }
    run.reportStatus = {
      status: "written",
      path: result.path,
      total: result.total,
      counts: {
        autoApproved: result.counts.autoApproved,
        manualApproved: result.counts.manualApproved,
        manualRejected: result.counts.manualRejected,
        blocked: result.counts.blocked,
        denied: result.counts.denied,
        failed: result.counts.failed,
        alreadySettled: result.counts.alreadySettled,
      },
    };
    return run.reportStatus;
  }

  async function sendNotice(report: RunReportStatus): Promise<void> {
    if (report.status !== "written" || report.total <= 0) return;
    const notice = services.notifications.permissionReportNotice({
      path: report.path,
      total: report.total,
      counts: report.counts,
    });
    try {
      await services.channel.send(notice);
    } catch (error) {
      services.logger.warn(
        `[telegram-notify] Informe de permisos escrito en ${report.path}, pero no se pudo avisar:`,
        error,
      );
    }
  }

  return { flush, sendNotice };
}
