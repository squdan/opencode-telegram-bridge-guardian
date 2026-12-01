/*
 * Resolución de la solicitud original de una sesión para el análisis LLM.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La solicitud puede haberse escrito en OpenCode, en Telegram o por API. Se
 * reutiliza el snapshot de `session.inbox.*` y, si se perdió, se consulta la
 * API local de OpenCode. No se inventa texto ni se usa el resultado del
 * asistente como si fuera una petición del usuario.
 */
import { requestTextForCurrentRun } from "../state";
import { withTimeout } from "../../shared/time";
import type { PluginServices } from "../../kernel/plugin-services";
import type { PreviousTurnContext, SessionState } from "../types";

const REMOTE_LOOKUP_TIMEOUT_MS = 1500;
const PREVIOUS_TURN_LOOKUP_TIMEOUT_MS = 2000;
const MAX_SESSION_CHAIN = 4;

type UserRequestOptions = {
  // Marca temporal del inicio del run; evita atribuir una petición anterior.
  notBefore?: number;
  allowRemote?: boolean;
};

/** Cadena de la sesión y sus padres, sin repetir IDs. */
function sessionChain(services: PluginServices, sessionID: string): SessionState[] {
  const chain: SessionState[] = [];
  const visited = new Set<string>();
  let current = services.sessionStatesByID.get(sessionID);
  while (current && !visited.has(current.sessionID) && chain.length < MAX_SESSION_CHAIN) {
    visited.add(current.sessionID);
    chain.push(current);
    current = current.parentID ? services.sessionStatesByID.get(current.parentID) : undefined;
  }
  return chain;
}

/**
 * Devuelve el texto de la solicitud del usuario para la sesión indicada.
 * Orden: snapshot del run actual, cadena de padres (subagentes) y, por último,
 * el último mensaje de usuario publicado por la API local de OpenCode.
 */
export async function resolveUserRequestText(
  services: PluginServices,
  sessionID: string,
  options: UserRequestOptions = {},
): Promise<string> {
  if (!sessionID) return "";

  const chain = sessionChain(services, sessionID);
  for (const current of chain) {
    const text = requestTextForCurrentRun(current).trim();
    if (text) return text;
  }

  if (options.allowRemote === false) return "";
  if (!services.formInteractions?.latestUserMessageText) return "";

  const candidates = chain.length ? chain : [null];
  for (const session of candidates) {
    const candidateID = session?.sessionID || sessionID;
    const notBefore =
      candidateID === sessionID ? Math.max(0, (options.notBefore || 0) - 5000) : 0;
    try {
      const text = (
        await withTimeout<string>(
          services.formInteractions.latestUserMessageText(candidateID, notBefore),
          REMOTE_LOOKUP_TIMEOUT_MS,
          "latestUserMessageText",
        )
      ).trim();
      if (!text) continue;
      if (session) {
        session.runRequestText = text;
        session.runRequestAt = session.runRequestAt || Date.now();
      }
      return text;
    } catch (error) {
      // La ausencia de contexto no debe bloquear el análisis: se continúa sin
      // solicitud y el prompt lo indicará explícitamente.
      services.logger.debug(
        `No se pudo recuperar la solicitud de la sesión ${candidateID} para el análisis:`,
        error,
      );
      continue;
    }
  }

  return "";
}

/**
 * Devuelve el turno anterior solo cuando el run actual se abrió tras un cambio
 * plan→build. No se envía en el resto de casos: el contexto del plan no debe
 * filtrarse a solicitudes normales ni a ciclos posteriores de build.
 */
export async function resolvePreviousTurnContext(
  services: PluginServices,
  sessionID: string,
  options: UserRequestOptions = {},
): Promise<PreviousTurnContext | null> {
  if (!sessionID) return null;

  const chain = sessionChain(services, sessionID);
  const gatedIndex = chain.findIndex((session) => session.includePlanContextForCurrentRun);
  const gated = gatedIndex >= 0 ? chain[gatedIndex] : null;
  const candidates = gatedIndex >= 0 ? chain.slice(gatedIndex) : chain;

  if (gated) {
    for (const session of candidates) {
      const turn = session.lastCompletedTurn;
      if (turn?.resultText?.trim()) return { ...turn };
    }
  }

  if (options.allowRemote === false) return null;
  if (!options.notBefore) return null;
  if (!services.formInteractions?.previousTurn) return null;

  // Se consulta la raíz de la cadena: el plan pertenece a la sesión principal,
  // no al subagente que pide el permiso.
  const target = candidates[candidates.length - 1] || gated;
  const targetID = target?.sessionID || sessionID;
  if (!gated) {
    // Sin estado (posible reinicio): solo se consulta si el agente actual es
    // build y no hay un turno conocido que demuestre lo contrario.
    const currentAgent = (target?.agentName || "").trim().toLowerCase();
    if (currentAgent !== "build") return null;
    if (chain.some((session) => session.lastCompletedTurn)) return null;
  }

  try {
    const turn = await withTimeout<PreviousTurnContext | null>(
      services.formInteractions.previousTurn(targetID, options.notBefore),
      PREVIOUS_TURN_LOOKUP_TIMEOUT_MS,
      "previousTurn",
    );
    if (!turn?.resultText?.trim()) return null;
    // El turno recuperado de la API también debe ser un plan: si el último
    // mensaje del asistente era de build, no es el contexto que buscamos.
    if ((turn.agentName || "").trim().toLowerCase() !== "plan") return null;
    const normalized: PreviousTurnContext = {
      requestText: String(turn.requestText || "").trim(),
      resultText: String(turn.resultText || "").trim(),
      agentName: String(turn.agentName || "").trim(),
      modelName: String(turn.modelName || "").trim(),
      completedAt: Number(turn.completedAt) || 0,
    };
    if (target) {
      target.lastCompletedTurn = normalized;
      // Inferido por la API (por ejemplo, tras un reinicio): se mantiene para
      // las siguientes solicitudes del mismo run.
      target.includePlanContextForCurrentRun = true;
    }
    return { ...normalized };
  } catch (error) {
    services.logger.debug(
      `No se pudo recuperar el turno anterior de ${targetID} para el análisis:`,
      error,
    );
    return null;
  }
}
