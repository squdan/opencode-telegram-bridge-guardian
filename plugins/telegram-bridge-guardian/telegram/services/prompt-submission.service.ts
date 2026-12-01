/*
 * Admisión de prompts desde Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Centraliza las comprobaciones que impiden confundir un prompt con la
 * respuesta a un formulario o a un permiso pendiente.
 */
import { CONFIG } from "../../shared/config";
import type { TelegramCommandServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";

export async function submitPromptToSession(
  services: TelegramCommandServices,
  sessionID: string,
  text: string,
): Promise<void> {
  services.formInteractions.pruneExpiredForms();
  if (services.unroutedFormTitlesByFormID.size > 0) {
    await services.telegramClient.sendMessage(
      t("prompt.form_unrouted"),
    );
    return;
  }
  if (!sessionID) {
    await services.telegramClient.sendMessage(
      t("error.no_active_session"),
    );
    return;
  }
  if (
    CONFIG.ENFORCE_WORKSPACE_ISOLATION &&
    !(await services.sessionWorkspace.isAllowed(sessionID))
  ) {
    await services.telegramClient.sendMessage(
      t("prompt.other_workspace", { id: sessionID }),
    );
    return;
  }
  if (services.pendingFormTitleBySessionID.has(sessionID)) {
    // El evento de cierre pudo perderse: se consulta la fuente real antes de
    // bloquear el prompt indefinidamente.
    await services.formInteractions.reconcileSession(sessionID);
    services.formInteractions.pruneExpiredForms();
  }
  if (services.pendingFormTitleBySessionID.has(sessionID)) {
    await services.telegramClient.sendMessage(
      t("prompt.form_pending", { id: sessionID }),
    );
    return;
  }
  if (services.pendingPermissionCardsByToken.size > 0) {
    // No se bloquea una sesión distinta. Una respuesta de chat no debe
    // confundirse con la respuesta de un permiso pendiente.
    const sessionHasPermission = [...services.pendingPermissionCardsByToken.values()].some(
      (pending) => pending.sessionID === sessionID,
    );
    if (sessionHasPermission) {
      await services.telegramClient.sendMessage(
        t("prompt.permission_pending"),
      );
      return;
    }
  }

  const session = services.getOrCreateSessionState(sessionID);
  const requestText = text.trim();
  try {
    // Se prepara el aviso de inicio antes de enviar el prompt: los eventos de
    // OpenCode pueden llegar durante la propia llamada y el reset posterior
    // borraría un aviso ya emitido.
    if (requestText) {
      session.lastUserRequestText = requestText;
      session.lastUserRequestAt = Date.now();
    }
    if (!session.running) services.eventSupport.resetStartNoticeForNextRun(session);
    // Nueva solicitud admitida desde Telegram: el historial de la anterior ya
    // no aplica. El evento de inbox/execution lo vuelve a hacer de forma
    // idempotente si el runtime lo emite.
    services.eventSupport.clearRequestHistory(sessionID);
    await services.ctx.session.prompt({ sessionID, text });
    services.logger.info(`Prompt admitido por OpenCode para la sesión ${sessionID}.`);
    await services.telegramClient.sendMessage(
      `${t("prompt.admitted")}\n${t("common.session")}: ${sessionID} · 🧭 ${session.agentName || t("prompt.mode_by_session")}\n${t("prompt.admitted_body")}`,
    );
  } catch (error) {
    services.logger.warn(
      `OpenCode no confirmó la admisión del prompt en la sesión ${sessionID}:`,
      error,
    );
    await services.telegramClient.sendMessage(
      t("prompt.failed", { id: sessionID, error: String(error) }),
    );
  }
}
