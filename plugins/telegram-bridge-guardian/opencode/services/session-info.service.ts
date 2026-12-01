/*
 * Información de sesión: aplicación de datos nativos y normalizados al estado.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * No conoce transporte ni presentación. La sesión se actualiza aquí para que
 * `session-tree` se centre en el árbol, runs y cierre.
 */
import * as path from "node:path";
import type { SessionSummary } from "../../contracts/runtime";
import { firstNumber, firstString, asObject } from "../../shared/text";
import { agentLabel, modelLabel } from "../labels";
import type { SessionState } from "../types";

export function unwrapSessionData(value: any): any {
  const object = asObject(value);
  return asObject(object?.data ?? object);
}

export type SessionInfoContext = {
  projectName: string;
  confirmedRootSessionIDs: Set<string>;
  branchForDirectory: (directory: string) => string;
};

export function createSessionInfoService(context: SessionInfoContext) {
  function applyInfo(
    state: SessionState,
    raw: any,
    options: { metadata?: boolean; authoritativeParent?: boolean } = {},
  ): void {
    const info = unwrapSessionData(raw);
    const infoID = firstString(info.id, info.sessionID);
    if (infoID && infoID !== state.sessionID) return;

    const fork = asObject(info.fork);
    const forkOf = firstString(fork.sessionID, fork.sessionId, info.forkOf);
    const parentID = firstString(info.parentID, info.session?.parentID);
    if (forkOf) {
      state.forkOf = forkOf;
      state.parentID = "";
    } else if (parentID) {
      state.forkOf = "";
      state.parentID = parentID;
    } else if (options.authoritativeParent) {
      state.forkOf = "";
      state.parentID = "";
      context.confirmedRootSessionIDs.add(state.sessionID);
    }

    const title = firstString(info.title, info.slug);
    if (title) state.title = title;

    const locationDirectory = firstString(info.location?.directory);
    const sessionSubpath = firstString(info.subpath);
    if (locationDirectory && path.isAbsolute(locationDirectory)) {
      state.directory = path.resolve(locationDirectory, sessionSubpath || ".");
      state.projectLabel = path.basename(locationDirectory) || context.projectName;
      state.branchName = context.branchForDirectory(state.directory);
    }

    if (options.metadata) {
      const model = modelLabel(info.model);
      const agent = agentLabel(info.agent);
      if (model) state.modelName = model;
      if (agent) state.agentName = agent;
    } else {
      if (!state.modelName) {
        const model = modelLabel(info.model);
        if (model) state.modelName = model;
      }
      if (!state.agentName) {
        const agent = agentLabel(info.agent);
        if (agent) state.agentName = agent;
      }
    }

    const time = asObject(info.time);
    const busyAt = firstNumber(time.busy);
    const idleAt = firstNumber(time.idle);
    if (busyAt !== null || idleAt !== null) {
      state.infoBusy = busyAt !== null && (idleAt === null || busyAt > idleAt);
    }

    const outcome = firstString(info.outcome).toLowerCase();
    const validOutcome =
      outcome === "succeeded" || outcome === "failed" || outcome === "interrupted";
    if (validOutcome && state.infoBusy !== true) state.lastOutcome = outcome;
    if (
      state.infoBusy === false &&
      state.lastOutcome !== "" &&
      Date.now() - state.lastActivityAt > 1000 &&
      state.pendingInbox.size === 0 &&
      state.activeShells.size === 0 &&
      state.idleBackground.size === 0
    ) {
      state.executing = false;
      state.running = false;
      if (state.status === "busy" || state.status === "retry") state.status = "idle";
    }
  }

  function applySummary(
    state: SessionState,
    summary: SessionSummary,
    options: { metadata?: boolean; authoritativeParent?: boolean } = {},
  ): void {
    if (summary.sessionID && summary.sessionID !== state.sessionID) return;

    if (summary.forkOf) {
      state.forkOf = summary.forkOf;
      state.parentID = "";
    } else if (summary.parentID) {
      state.forkOf = "";
      state.parentID = summary.parentID;
    } else if (options.authoritativeParent) {
      state.forkOf = "";
      state.parentID = "";
      context.confirmedRootSessionIDs.add(state.sessionID);
    }

    if (summary.title) state.title = summary.title;

    if (summary.directory && path.isAbsolute(summary.directory)) {
      state.directory = path.resolve(summary.directory, summary.subpath || ".");
      state.projectLabel = path.basename(summary.directory) || context.projectName;
      state.branchName = context.branchForDirectory(state.directory);
    }

    if (options.metadata) {
      const model = modelLabel(summary.model);
      const agent = agentLabel(summary.agent);
      if (model) state.modelName = model;
      if (agent) state.agentName = agent;
    } else {
      if (!state.modelName) {
        const model = modelLabel(summary.model);
        if (model) state.modelName = model;
      }
      if (!state.agentName) {
        const agent = agentLabel(summary.agent);
        if (agent) state.agentName = agent;
      }
    }

    if (summary.busyAt !== undefined || summary.idleAt !== undefined) {
      state.infoBusy =
        summary.busyAt !== undefined &&
        (summary.idleAt === undefined || summary.busyAt > summary.idleAt);
    }

    const outcome = String(summary.outcome || "").toLowerCase();
    const validOutcome =
      outcome === "succeeded" || outcome === "failed" || outcome === "interrupted";
    if (validOutcome && state.infoBusy !== true) state.lastOutcome = outcome;
    if (
      state.infoBusy === false &&
      state.lastOutcome !== "" &&
      Date.now() - state.lastActivityAt > 1000 &&
      state.pendingInbox.size === 0 &&
      state.activeShells.size === 0 &&
      state.idleBackground.size === 0
    ) {
      state.executing = false;
      state.running = false;
      if (state.status === "busy" || state.status === "retry") state.status = "idle";
    }
  }

  return { applyInfo, applySummary };
}
