/*
 * Verificación y selección de una sesión desde Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Compartido por /use y por los botones de /sessions para que ambos caminos
 * apliquen exactamente las mismas comprobaciones.
 */
import { CONFIG } from "../../shared/config";
import { t } from "../../shared/i18n/index";
import { asObject, firstString } from "../../shared/text";
import { isDirectoryInsideWorkspace } from "../../opencode/services/session-workspace.service";
import type { TelegramCommandServices } from "../../kernel/plugin-services";

export type SessionSelectionResult = {
  ok: boolean;
  sessionID: string;
  title: string;
  error: string;
};

export async function selectSessionByID(
  services: TelegramCommandServices,
  id: string,
): Promise<SessionSelectionResult> {
  try {
    // Verificamos el ID consultando OpenCode; no se asume que exista por el texto.
    const session = asObject(await services.ctx.session.get({ sessionID: id }));
    const verifiedID = firstString(
      session?.id,
      session?.sessionID,
      session?.data?.id,
      session?.data?.sessionID,
    );
    if (verifiedID !== id) throw new Error(t("session.mismatch"));

    // No se permite pilotar sesiones de otro workspace desde Telegram.
    const locationDirectory = firstString(
      session?.location?.directory,
      session?.data?.location?.directory,
    );
    if (
      CONFIG.ENFORCE_WORKSPACE_ISOLATION &&
      locationDirectory &&
      !isDirectoryInsideWorkspace(services.workspaceRoot, locationDirectory)
    ) {
      throw new Error(
        t("session.other_workspace", { id, directory: locationDirectory }),
      );
    }

    const title = firstString(
      session?.title,
      session?.data?.title,
      services.knownRootSessions.get(id)?.title,
      t("session.default_title"),
    );
    const createdAt =
      services.formatter.sessionCreatedAt(session?.data ?? session) ||
      services.knownRootSessions.get(id)?.createdAt ||
      undefined;
    services.knownRootSessions.set(id, { sessionID: id, title, createdAt });
    services.activeSessionID = id;

    const state = services.getOrCreateSessionState(id);
    services.sessionTree.applySessionInfo(state, session, {
      metadata: true,
      authoritativeParent: true,
    });
    if (!state.parentID && !state.forkOf) services.confirmedRootSessionIDs.add(id);
    state.infoFetchedAt = Date.now();
    if (!state.title) state.title = title;
    void Promise.resolve(services.dashboard?.refresh?.(true)).catch((error: unknown) => {
      services.logger.debug("No se pudo refrescar el panel tras seleccionar sesión:", error);
    });

    return { ok: true, sessionID: id, title, error: "" };
  } catch (error) {
    return { ok: false, sessionID: id, title: "", error: String(error) };
  }
}
