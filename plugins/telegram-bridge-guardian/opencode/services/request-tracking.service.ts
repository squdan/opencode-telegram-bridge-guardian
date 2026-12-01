/*
 * Registro temporal del texto de la solicitud que originó cada ejecución.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El botón «Mostrar solicitud» usa un snapshot: no vuelve a consultar OpenCode
 * al pulsarlo, de modo que muestra exactamente el texto asociado al aviso de
 * inicio correspondiente.
 */
import { randomBytes } from "node:crypto";
import type { PluginServices } from "../../kernel/plugin-services";
import type { StoredStartRequest } from "../types";

const START_REQUEST_TTL_MS = 24 * 60 * 60 * 1000;
const START_REQUEST_MAX_ENTRIES = 20;
const START_REQUEST_TEXT_MAX_CHARS = 32000;

export function createRequestTracking(services: PluginServices) {
  function pruneExpiredRequests(now = Date.now()): void {
    for (const [token, request] of services.startedRequestsByToken) {
      if (request.expiresAt <= now) services.startedRequestsByToken.delete(token);
    }
  }

  function evictOldestRequest(): void {
    let candidateToken = "";
    let candidateAt = Number.POSITIVE_INFINITY;
    for (const [token, request] of services.startedRequestsByToken) {
      const run = services.runsByRootSessionID.get(request.sessionID);
      // Se prefieren entradas de runs ya finalizados para no romper el botón
      // de una ejecución activa.
      if (run && !run.finalized) continue;
      if (request.createdAt < candidateAt) {
        candidateAt = request.createdAt;
        candidateToken = token;
      }
    }
    if (!candidateToken) {
      for (const [token, request] of services.startedRequestsByToken) {
        if (request.createdAt < candidateAt) {
          candidateAt = request.createdAt;
          candidateToken = token;
        }
      }
    }
    if (candidateToken) services.startedRequestsByToken.delete(candidateToken);
  }

  function storeStartedRequest(
    sessionID: string,
    title: string,
    text: string,
    startedAt: number,
  ): string {
    pruneExpiredRequests();
    while (services.startedRequestsByToken.size >= START_REQUEST_MAX_ENTRIES) {
      const before = services.startedRequestsByToken.size;
      evictOldestRequest();
      if (services.startedRequestsByToken.size >= before) break;
    }

    const token = randomBytes(8).toString("hex");
    const now = Date.now();
    const trimmedText =
      text.length > START_REQUEST_TEXT_MAX_CHARS
        ? `${text.slice(0, START_REQUEST_TEXT_MAX_CHARS)}\n… [truncado]`
        : text;
    const expiresAt = now + START_REQUEST_TTL_MS;
    services.startedRequestsByToken.set(token, {
      sessionID,
      title,
      text: trimmedText,
      createdAt: now,
      startedAt,
      expiresAt,
    });
    const timer = setTimeout(() => {
      const current = services.startedRequestsByToken.get(token);
      if (current?.expiresAt === expiresAt) services.startedRequestsByToken.delete(token);
    }, START_REQUEST_TTL_MS);
    (timer as any).unref?.();
    return token;
  }

  function getStartedRequest(token: string): StoredStartRequest | undefined {
    const request = services.startedRequestsByToken.get(token);
    if (!request) return undefined;
    if (request.expiresAt <= Date.now()) {
      services.startedRequestsByToken.delete(token);
      return undefined;
    }
    return request;
  }

  function deleteStartedRequest(token: string): void {
    if (token) services.startedRequestsByToken.delete(token);
  }

  return {
    storeStartedRequest,
    getStartedRequest,
    deleteStartedRequest,
    pruneExpiredRequests,
  };
}
