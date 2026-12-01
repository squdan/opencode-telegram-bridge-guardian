/*
 * Handler de evento(s): "session.created", "session.viewed".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 *
 * Comparten la actualización del catálogo; created actualiza parentID y viewed solo la ubicación.
 */
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";
import { t } from "../../shared/i18n/index";

/**
 * Cuándo se ejecuta:
 *  - se crea o se abre una sesión.
 *
 * Efectos:
 *  - Registra el catálogo, la relación padre-hijo y la ubicación de la sesión.
 */
export class SessionCreatedOrViewedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.created", "session.viewed"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, runtimeEvent } = context;

    if (
      runtimeEvent.type === "session.updated" &&
      (runtimeEvent.change === "created" || runtimeEvent.change === "viewed")
    ) {
      if (sessionID) {
        const previous = services.knownRootSessions.get(sessionID);
        const previousTitle = previous?.title || services.sessionStatesByID.get(sessionID)?.title;
        const title = runtimeEvent.session.title || previousTitle || t("common.session_default");
        const createdAt =
          services.formatter.sessionCreatedAt(runtimeEvent.session) || previous?.createdAt;
        services.knownRootSessions.set(sessionID, { sessionID, title, createdAt });
        const createdSession = services.getOrCreateSessionState(sessionID);
        if (runtimeEvent.change === "created") {
          // session.created incluye parentID/agent/model/location. Es una
          // fuente autoritativa para la relación padre-hijo.
          services.sessionTree.applySessionSummary(createdSession, runtimeEvent.session, {
            metadata: true,
            authoritativeParent: true,
          });
          services.sessionTree.invalidateChildListCache(createdSession.parentID || sessionID);
          if (!createdSession.parentID && !createdSession.forkOf)
            services.confirmedRootSessionIDs.add(sessionID);
          createdSession.infoFetchedAt = Date.now();
        } else {
          // session.viewed no incluye parentID: no se debe borrar una
          // relación ya conocida. Se refresca desde services.ctx.session.get.
          if (title) createdSession.title = title;
          if (await services.sessionWorkspace.isAllowed(sessionID)) {
            // No se selecciona automáticamente una sesión de subagente o de
            // otro workspace. Se refresca la información antes de decidir.
            const refreshed = await services.sessionTree.refreshSessionInfo(
              sessionID,
              true,
              true,
            );
            if (!refreshed?.parentID && !refreshed?.forkOf) services.activeSessionID = sessionID;
          } else {
            void services.eventSupport.refreshSessionLocation(sessionID).catch((error: unknown) => {
              services.logger.error(
                `No se pudo refrescar la ubicación de la sesión ${sessionID}:`,
                error,
              );
            });
          }
        }
        if (!createdSession.title) createdSession.title = title;
      }
      return;
    }
  }
}
