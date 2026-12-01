/*
 * Helpers compartidos por los handlers de eventos de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { CONFIG } from "../../shared/config";
import { redactSecrets } from "../../shared/redaction";
import { withTimeout } from "../../shared/time";
import { agentLabel, modelLabel } from "../labels";
import { accumulatedSessionText, requestTextForCurrentRun } from "../state";
import { asObject, firstNumber, firstString } from "../../shared/text";
import { safeJson } from "../../shared/json";
import { callbackData } from "../../shared/callback-data";
import { t } from "../../shared/i18n/index";
import type { PluginServices } from "../../kernel/plugin-services";
import type { SessionState } from "../types";

export function createEventSupport(services: PluginServices) {
  function describeEventError(data: any): string {
    const error = asObject(data?.error);
    const nested = asObject(error.data);
    return redactSecrets(
      firstString(
        nested.message,
        error.message,
        data?.message,
        data?.reason,
        typeof data?.error === "string" ? data.error : "",
        safeJson(data?.error || data),
      ),
    );
  }

  function accumulateUsage(data: any, session: SessionState): void {
    // Los eventos V2 traen tokens y coste en campos hermanos:
    // { cost, tokens: { input, output, ... } }. Se recorren todos los
    // candidatos sin retornar en el primero para no perder el coste.
    const candidates = [data?.usage, data?.tokens, data?.info?.tokens, data?.info, data];
    let found = false;
    for (const candidate of candidates) {
      if (!candidate || typeof candidate !== "object") continue;
      const input = firstNumber(
        candidate.input,
        candidate.inputTokens,
        candidate.input_tokens,
        candidate.promptTokens,
      );
      const output = firstNumber(
        candidate.output,
        candidate.outputTokens,
        candidate.output_tokens,
        candidate.completionTokens,
      );
      const cost = firstNumber(candidate.cost, candidate.totalCost, candidate.total_cost);
      if (input !== null) {
        session.inputTokens = Math.max(session.inputTokens, input);
        found = true;
      }
      if (output !== null) {
        session.outputTokens = Math.max(session.outputTokens, output);
        found = true;
      }
      if (cost !== null) {
        session.totalCost = Math.max(session.totalCost, cost);
        found = true;
      }
    }
    if (found) session.usageKnown = true;
  }

  async function flushPendingProgress(sessionID: string): Promise<void> {
    if (!CONFIG.NOTIFY_ON_PROGRESS) return;
    const session = services.sessionStatesByID.get(sessionID);
    if (!session) return;
    const text = session.lastCompletedText.trim();
    if (text.length < CONFIG.PROGRESS_MIN_CHARS || text.length > CONFIG.PROGRESS_MAX_CHARS) return;
    if (text === session.lastProgressText) return;
    if (!session.running) return;

    session.lastProgressText = text;
    session.lastProgressAt = Date.now();
    const progressBody = CONFIG.INCLUDE_PROGRESS_TEXT
      ? text
      : t("event.progress_hidden");
    const metadata = `${t("event.progress_title")}\n${t("common.session")}: ${sessionID}`;
    await services.telegramClient.sendMessage(`${metadata}\n\n${progressBody}`);
    // El texto se conserva para poder ofrecerlo en el botón «Mostrar resultado»
    // cuando la ejecución termine. lastProgressText evita reenviar el progreso.
  }

  function clearStartNoticeTimer(session: SessionState): void {
    if (session.startNoticeTimer) {
      clearTimeout(session.startNoticeTimer);
      session.startNoticeTimer = null;
    }
  }

  function resetStartNoticeForNextRun(session: SessionState): void {
    clearStartNoticeTimer(session);
    session.startNoticeSent = false;
  }

  /**
   * Borra el historial visible de solicitudes de una sesión al empezar otra
   * petición: auditoría, decisiones, botones de solicitud/resultado y detalles
   * de permisos ya decididos. No toca permisos o formularios aún pendientes.
   */
  function clearRequestHistory(sessionID: string): void {
    if (sessionID) services.auditLog?.clearSession?.(sessionID);
    if (sessionID) services.decisionAudit?.clearSession?.(sessionID);
    for (const [token, request] of services.startedRequestsByToken) {
      if (request.sessionID === sessionID) services.startedRequestsByToken.delete(token);
    }
    for (const [token, result] of services.finalResultsByToken) {
      if (result.sessionID === sessionID) services.finalResultsByToken.delete(token);
    }
    for (const [id, snapshot] of services.decidedPermissionSnapshotsByID) {
      if (snapshot.sessionID === sessionID) services.decidedPermissionSnapshotsByID.delete(id);
    }
  }

  /** Limpia todo el historial y los estados efímeros al descargar el plugin. */
  function clearAllRequestHistory(): void {
    services.auditLog?.clearAll?.();
    services.decisionAudit?.clearAll?.();
    services.startedRequestsByToken?.clear?.();
    services.finalResultsByToken?.clear?.();
    services.decidedPermissionSnapshotsByID?.clear?.();
    for (const pending of services.pendingPermissionCardsByToken?.values?.() || []) {
      if (pending.flushTimer) clearTimeout(pending.flushTimer);
      pending.flushTimer = null;
    }
    services.pendingPermissionCardsByToken?.clear?.();
    services.permissionCardTokenByRequest?.clear?.();
    services.permissionCardTokenByGroupKey?.clear?.();
    services.pendingFormTitleBySessionID?.clear?.();
    services.unroutedFormTitlesByFormID?.clear?.();
    services.capturedToolInputsBySessionAndCall?.clear?.();
    services.streamingToolInputBuffersBySessionAndCall?.clear?.();
  }

  /**
   * Antes de publicar una pregunta interactiva, ofrece el texto que el
   * asistente ya generó. La solicitud sigue abierta (el formulario pendiente
   * impide el cierre), pero el usuario puede leer el resultado mientras
   * responde. No finaliza el run ni lo marca como completado.
   */
  async function announceResultBeforeInteraction(sessionID: string): Promise<void> {
    if (!CONFIG.NOTIFY_ON_SUCCESS || !sessionID) return;
    const session = services.sessionStatesByID.get(sessionID);
    if (!session) return;
    if (services.sessionTree.isSubagentSession(sessionID)) return;
    const summary = (session.lastCompletedText || accumulatedSessionText(session)).trim();
    if (!summary) return;
    // Evita repetir el mismo texto si se encadenan varias preguntas.
    if (session.lastOfferedResultText === summary) return;

    const token = services.sessionTree.storeFinalResult(sessionID, session.title, summary);
    const sent = await services.telegramClient.sendMessage(
      `${t("form.result_available")}\n${t("common.session")}: ${sessionID}\n\n${t("form.result_available_body")}`,
      {
        inline_keyboard: [
          [{ text: t("common.button.result"), callback_data: callbackData("result", token) }],
        ],
      },
    );
    if (!sent) {
      services.finalResultsByToken.delete(token);
      return;
    }
    session.lastOfferedResultText = summary;
  }

  async function announceRunStarted(
    sessionID: string,
    _title = "🚀 Iniciando el procesamiento de tu solicitud",
  ): Promise<void> {
    const current = services.sessionStatesByID.get(sessionID);
    if (!current || current.startNoticeSent) return;
    clearStartNoticeTimer(current);

    const isSubagent = services.sessionTree.isSubagentSession(sessionID);
    if (isSubagent && !CONFIG.NOTIFY_ON_SUBAGENT_START) {
      // El aviso de inicio de subagentes es opt-in: por defecto no se envía.
      // Se marca como enviado para que el temporizador de respaldo y los
      // pasos posteriores no lo reintenten.
      current.startNoticeSent = true;
      return;
    }
    const startedAt =
      Math.max(current.startedAt || 0, current.runRequestAt || 0) || Date.now();

    let requestText = requestTextForCurrentRun(current).trim();
    if (!isSubagent && !requestText) {
      // El evento inbox.enqueued suele llegar antes, pero si se perdió se
      // intenta una lectura puntual sin bloquear el arranque más de 1,5 s.
      try {
        requestText = (
          await withTimeout<string>(
            services.formInteractions.latestUserMessageText(sessionID, startedAt - 5000),
            1500,
            "latestUserMessageText",
          )
        ).trim();
      } catch {
        requestText = "";
      }
      if (requestText) {
        current.runRequestText = requestText;
        current.runRequestAt = current.runRequestAt || Date.now();
      }
    }

    let token = "";
    if (!isSubagent) {
      // El token se conserva aunque el aviso de inicio esté desactivado: lo
      // usan el dashboard y la auditoría para mostrar la solicitud original.
      token = services.requestTracking.storeStartedRequest(
        sessionID,
        current.title,
        requestText,
        startedAt,
      );
      void Promise.resolve(
        services.dashboard?.beginRequest?.(sessionID, startedAt, token),
      ).catch((error: unknown) => {
        services.logger.debug("No se pudo registrar el panel de la solicitud:", error);
      });
    }

    // Con el dashboard activo, el inicio de la sesión raíz ya está visible en
    // el panel; el mensaje independiente solo añade ruido. Los subagentes y el
    // modo sin dashboard conservan el aviso.
    if (!CONFIG.NOTIFY_ON_START || (!isSubagent && CONFIG.DASHBOARD_ENABLED)) {
      current.startNoticeSent = true;
      return;
    }

    const card = services.notifications.runStarted({
      context: {
        project: current.projectLabel || services.projectName,
        branch: current.branchName || services.currentGitBranch,
        model: current.modelName || t("common.unknown"),
        agent: services.displayAgent(current.agentName || "") || t("common.unknown"),
      },
      sessionID,
      title: current.title,
      subagent: isSubagent,
      metadataPending: !current.modelName || !current.agentName,
      requestToken: token || undefined,
      statusToken: token || undefined,
    });
    const sent = (await services.channel.send({ ...card, silent: true })).ok;
    if (sent) current.startNoticeSent = true;
    else if (token) services.requestTracking.deleteStartedRequest(token);
  }

  function applyStepMetadata(
    session: SessionState,
    data: any,
  ): { model: string; agent: string; modelWasMissing: boolean; agentWasMissing: boolean } {
    const modelWasMissing = !session.modelName;
    const agentWasMissing = !session.agentName;
    const model = modelLabel(data?.model);
    const agent = agentLabel(data?.agent);
    if (model) session.modelName = model;
    if (agent) {
      session.agentName = agent;
      // El agente del run actual puede no estar disponible al arrancar; se
      // completa con el primer paso real. Así el cierre no atribuye el plan al
      // modo build si el usuario cambia de modo durante la ventana de cierre.
      if (session.running) session.runAgentName = agent;
    }
    return { model, agent, modelWasMissing, agentWasMissing };
  }

  async function refreshSessionLocation(sessionID: string): Promise<void> {
    await services.sessionTree.refreshSessionInfo(sessionID, true, true);
  }

  return {
    describeEventError,
    accumulateUsage,
    flushPendingProgress,
    clearStartNoticeTimer,
    resetStartNoticeForNextRun,
    clearRequestHistory,
    clearAllRequestHistory,
    announceResultBeforeInteraction,
    announceRunStarted,
    applyStepMetadata,
    refreshSessionLocation,
  };
}
