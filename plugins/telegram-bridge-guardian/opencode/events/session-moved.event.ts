/*
 * Handler de evento(s): "session.moved".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 */
import * as path from "node:path";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - una sesión cambia de ubicación.
 *
 * Efectos:
 *  - Actualiza directorio, proyecto y rama.
 */
export class SessionMovedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.moved"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { session, sessionID, runtimeEvent } = context;

    if (runtimeEvent.type === "session.updated" && runtimeEvent.change === "moved") {
      if (session) {
        const locationDirectory = runtimeEvent.session.directory;
        const sessionSubpath = runtimeEvent.subpath || "";
        if (locationDirectory && path.isAbsolute(locationDirectory)) {
          session.directory = path.resolve(locationDirectory, sessionSubpath || ".");
          session.projectLabel = path.basename(locationDirectory) || services.projectName;
          session.branchName = services.branchForDirectory(session.directory);
        }
      }
      if (sessionID) services.sessionWorkspace.forget(sessionID);
      return;
    }
  }
}
