/*
 * Handler de evento(s): "permission.replied", "permission.v2.replied".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 *
 * Los alias permission.* y permission.v2.* representan la misma respuesta.
 */
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - OpenCode confirma que un permiso se resolvió.
 *
 * Efectos:
 *  - Quita la solicitud de la tarjeta y reevalúa el árbol.
 */
export class PermissionRepliedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["permission.replied", "permission.v2.replied"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, runtimeEvent } = context;

    if (runtimeEvent.type === "permission.resolved") {
      const requestID = runtimeEvent.requestID;
      if (requestID && sessionID) {
        services.permissionReport?.recordSettled?.(
          sessionID,
          requestID,
          "resuelta por OpenCode u otra interfaz",
        );
        const key = `${sessionID}:${requestID}`;
        const token = services.permissionCardTokenByRequest.get(key);
        const pending = token ? services.pendingPermissionCardsByToken.get(token) : undefined;
        if (pending) {
          const removedDetail = pending.details.find((item) => item.requestID === requestID);
          if (removedDetail?.autoStatus === "evaluating") {
            pending.autoEvaluations = Math.max(0, pending.autoEvaluations - 1);
          }
          pending.requestIDs = pending.requestIDs.filter((id) => id !== requestID);
          pending.details = pending.details.filter((item) => item.requestID !== requestID);
          pending.summary = pending.details.map((item) => item.summary).join("\n");
          services.permissionCardTokenByRequest.delete(key);
          if (pending.requestIDs.length === 0) {
            services.permissionManager.removePendingPermission(token!);
          } else if (pending.autoEvaluations === 0 && !pending.sent) {
            services.permissionManager.scheduleCardDelivery(token!, 0);
          }
        }
        services.sessionTree.invalidatePermissionListCache(sessionID);
      }
      services.sessionTree.scheduleTreeReevaluation(sessionID, 0);
      return;
    }
  }
}
