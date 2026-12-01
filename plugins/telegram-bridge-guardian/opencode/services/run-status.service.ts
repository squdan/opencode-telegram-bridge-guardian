/*
 * Descripción del estado de una solicitud para el operador.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Es una capa de presentación de datos de dominio: no decide permisos ni
 * modifica estado. Recibe el contexto necesario de forma explícita.
 */
import { formatDateForLocale, formatDuration } from "../../shared/time";
import { truncatePlainText } from "../../shared/text";
import { formatNumber, t } from "../../shared/i18n/index";
import type { RunState, SessionState, StoredStartRequest } from "../types";

export type RunStatusContext = {
  getState: (sessionID: string) => SessionState | undefined;
  getRun: (sessionID: string) => RunState | undefined;
  collectTreeSessionIDs: (rootID: string) => Set<string>;
  pendingPermissions: () => Iterable<{ sessionID: string; requestIDs: string[] }>;
  hasPendingForm: (sessionID: string) => boolean;
  decisionCounts: (
    sessionID: string,
  ) => { manualApproved: number; autoApproved: number; manualRejected: number } | undefined;
};

export function createRunStatusService(context: RunStatusContext) {
  function describe(request: StoredStartRequest): { short: string; long: string } {
    const sessionID = request.sessionID;
    const state = context.getState(sessionID);
    const run = context.getRun(sessionID);
    const tree = context.collectTreeSessionIDs(sessionID);
    const now = Date.now();
    const startedAt = run?.startedAt || request.startedAt || request.createdAt;
    const terminalActivityAt =
      state && !state.running && !state.executing && state.lastOutcome
        ? Math.max(state.lastIdleAt || 0, state.lastActivityAt || 0)
        : 0;
    const endedAt =
      run?.finalized && run.completedAt
        ? run.completedAt
        : terminalActivityAt > startedAt
          ? terminalActivityAt
          : now;
    const duration = formatDuration(Math.max(0, endedAt - startedAt));

    let lastActivityAt = run?.lastActivityAt || 0;
    for (const id of tree) {
      lastActivityAt = Math.max(lastActivityAt, context.getState(id)?.lastActivityAt || 0);
    }
    if (!lastActivityAt) lastActivityAt = startedAt;
    const inactiveMs = Math.max(0, now - lastActivityAt);

    const children = [...tree].filter((id) => id !== sessionID);
    const activeChildren = children.filter((id) => {
      const item = context.getState(id);
      return Boolean(
        item &&
          (item.executing || item.running || item.status === "busy" || item.status === "retry"),
      );
    }).length;

    let activeShells = 0;
    let queuedInputs = 0;
    let backgroundWork = 0;
    for (const id of tree) {
      const item = context.getState(id);
      if (!item) continue;
      activeShells += item.activeShells.size;
      queuedInputs += item.pendingInbox.size;
      backgroundWork += item.idleBackground.size;
    }

    const pendingGroups = [...context.pendingPermissions()].filter((pending) =>
      tree.has(pending.sessionID),
    );
    const pendingRequests = pendingGroups.reduce(
      (total, pending) => total + pending.requestIDs.length,
      0,
    );
    const pendingForms = [...tree].filter((id) => context.hasPendingForm(id)).length;

    const running =
      Boolean(
        state &&
          (state.executing ||
            state.running ||
            state.status === "busy" ||
            state.status === "retry"),
      ) || Boolean(run && !run.finalized);
    const outcome = state?.lastOutcome || "";

    let statusLabel = t("status.idle");
    if (state?.status === "retry") statusLabel = t("status.retry");
    else if (pendingForms > 0 && !run?.finalized) statusLabel = t("status.waiting_form");
    else if (pendingGroups.length > 0 && !run?.finalized) statusLabel = t("status.waiting_permission");
    else if (running) statusLabel = t("status.running");
    else if (outcome === "failed") statusLabel = t("status.failed");
    else if (outcome === "interrupted") statusLabel = t("status.interrupted");
    else if (outcome === "succeeded" || run?.finalized) statusLabel = t("status.succeeded");

    const rootTitle = request.title || state?.title || t("common.session");
    const preview = truncatePlainText((request.text || "").replace(/\s+/g, " ").trim(), 140);
    const lines = [
      `${t("status.details_title")} · ${statusLabel}`,
      `${t("common.session")}: ${sessionID}`,
      rootTitle ? `📝 ${rootTitle}` : "",
      preview ? `📨 ${preview}` : "",
      `${t("status.started_at", { time: formatDateForLocale(new Date(startedAt).toISOString()) })} · ${t("status.duration", { duration })}`,
      t("status.last_activity", {
        duration: inactiveMs < 1000 ? t("common.now") : formatDuration(inactiveMs),
      }),
      `${t("status.title")}: ${statusLabel}`,
    ].filter(Boolean);

    const activeTools = [
      ...new Set(
        [...tree].flatMap((id) => [...(context.getState(id)?.toolNames.values() || [])]),
      ),
    ].slice(0, 4);
    if (activeTools.length) lines.push(t("status.tools", { tools: activeTools.join(", ") }));
    if (children.length > 0) {
      lines.push(
        activeChildren
          ? t("status.subagents_active", { count: children.length, active: activeChildren })
          : t("status.subagents", { count: children.length }),
      );
    }
    if (activeShells || queuedInputs || backgroundWork) {
      lines.push(
        [
          activeShells ? t("status.shells", { count: activeShells }) : "",
          queuedInputs ? t("status.queued", { count: queuedInputs }) : "",
          backgroundWork ? t("status.background", { count: backgroundWork }) : "",
        ]
          .filter(Boolean)
          .join(" · "),
      );
    }
    if (pendingGroups.length || pendingForms) {
      const requestsLabel =
        pendingRequests === 1
          ? t("permission.request_count.one", { count: 1 })
          : t("permission.request_count.other", { count: pendingRequests });
      lines.push(
        t("status.pending", {
          pending: `${requestsLabel} · ${pendingForms} ${t("form.title").toLowerCase()}`,
        }),
      );
    }
    const decisions = context.decisionCounts(sessionID);
    if (decisions) {
      const total =
        decisions.manualApproved + decisions.autoApproved + decisions.manualRejected;
      if (total > 0) {
        lines.push(
          t("status.decisions", {
            manual: decisions.manualApproved,
            auto: decisions.autoApproved,
            rejected: decisions.manualRejected,
          }),
        );
      }
    }
    if (state && state.usageKnown && (state.inputTokens || state.outputTokens || state.totalCost > 0)) {
      if (state.inputTokens || state.outputTokens) {
        lines.push(
          t("status.tokens", {
            input: formatNumber(state.inputTokens),
            output: formatNumber(state.outputTokens),
          }),
        );
      }
      if (state.totalCost > 0) {
        lines.push(t("status.cost", { cost: `$${state.totalCost.toFixed(6)}` }));
      }
    }
    if (running && inactiveMs >= 120000) {
      lines.push(t("status.no_activity_warning", { duration: formatDuration(inactiveMs) }));
    }
    if (!running && (outcome === "succeeded" || run?.finalized)) {
      lines.push(t("status.result_in_close"));
    }

    const pendingShort = pendingGroups.length
      ? ` · ${pendingGroups.length} ${t("permission.title").toLowerCase()}`
      : pendingForms
        ? ` · ${pendingForms} ${t("form.title").toLowerCase()}`
        : "";
    const subagentShort = children.length
      ? ` · ${t("status.subagents", { count: children.length })}`
      : "";
    return {
      short: `${statusLabel} · ${duration}${subagentShort}${pendingShort}`,
      long: lines.join("\n"),
    };
  }

  return { describe };
}
