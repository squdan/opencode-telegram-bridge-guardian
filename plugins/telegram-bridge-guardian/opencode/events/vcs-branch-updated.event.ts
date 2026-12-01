/*
 * Handler de evento(s): "vcs.branch.updated".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import * as path from "node:path";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - cambia la rama Git.
 *
 * Efectos:
 *  - Actualiza la rama de las sesiones de la misma ubicación.
 */
export class VcsBranchUpdatedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["vcs.branch.updated"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { runtimeEvent } = context;

    if (runtimeEvent.type === "vcs.changed") {
      const branch = runtimeEvent.branch;
      if (branch) {
        services.currentGitBranch = branch;
        const eventDirectory = runtimeEvent.directory;
        const resolvedEventDirectory = eventDirectory ? path.resolve(eventDirectory) : "";
        for (const state of services.sessionStatesByID.values()) {
          // vcs.branch.updated no incluye sessionID. Solo se actualizan las
          // sesiones de la misma ubicación (incluidos sus subpaths); las de
          // otros worktrees conservan su rama. Las sesiones sin ubicación
          // conocida se asumen locales.
          const resolvedStateDirectory = state.directory ? path.resolve(state.directory) : "";
          const sameDirectory =
            !resolvedEventDirectory ||
            !resolvedStateDirectory ||
            resolvedStateDirectory === resolvedEventDirectory ||
            resolvedStateDirectory.startsWith(resolvedEventDirectory + path.sep);
          if (sameDirectory) state.branchName = branch;
        }
      }
      return;
    }
  }
}
