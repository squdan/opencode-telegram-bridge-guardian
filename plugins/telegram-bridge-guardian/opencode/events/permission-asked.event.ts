/*
 * Handler de evento(s): "permission.asked", "permission.v2.asked".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 *
 * Los alias permission.* y permission.v2.* representan la misma solicitud.
 */
import { CONFIG } from "../../shared/config";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - OpenCode solicita un permiso.
 *
 * Efectos:
 *  - Canonicaliza la solicitud, la agrupa y envía la tarjeta de permisos.
 */
export class PermissionAskedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["permission.asked", "permission.v2.asked"] as const;
  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, runtimeEvent } = context;

    if (runtimeEvent.type === "permission.requested") {
      // La autoaprobación debe evaluar la solicitud aunque el operador haya
      // silenciado las tarjetas informativas.
      if (CONFIG.NOTIFY_ON_PERMISSIONS || services.autoApproval?.isEnabled?.())
        await services.permissionManager.announceNormalizedPermission(runtimeEvent.request);
      services.sessionTree.scheduleTreeReevaluation(sessionID, 0);
      return;
    }
  }
}
