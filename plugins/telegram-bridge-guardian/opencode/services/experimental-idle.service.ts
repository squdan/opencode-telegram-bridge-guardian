/*
 * Procesamiento de `experimental.idle`.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Interpreta el snapshot de trabajo en segundo plano del runtime y limpia el
 * estado de la sesión sin depender del transporte.
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { asObject, firstString } from "../../shared/text";
import type { IdleBackgroundWork } from "../types";

export function createExperimentalIdleHandler(
  services: PluginServices,
  hooks: {
    clearParentBackgroundReference: (sessionID: string) => void;
    noteTreeActivity: (sessionID: string) => void;
    scheduleTreeReevaluation: (sessionID: string, delayMs?: number) => void;
  },
) {
  return function handleExperimentalIdle(input: any): void {
    const sessionID = firstString(input?.sessionID, input?.data?.sessionID);
    if (!sessionID) return;
    const state = services.getOrCreateSessionState(sessionID);
    const now = Date.now();
    state.idleHookSeen = true;
    state.status = "idle";
    state.infoBusy = false;
    state.lastIdleAt = now;
    state.executing = false;
    state.running = false;
    // No se borra startNoticeSent: el aviso ya enviado pertenece a este ciclo.
    // Solo se cancela un timer que aún no hubiera llegado a enviarse.
    services.eventSupport.clearStartNoticeTimer(state);
    // El hook se ejecuta cuando no queda input pendiente.
    state.pendingInbox.clear();
    state.pendingUserRequestByInboxID.clear();

    const owned = new Map<string, IdleBackgroundWork>();
    const ownedShells = new Map<string, { command: string; startedAt: number }>();
    const background = Array.isArray(input?.background) ? input.background : [];
    for (const raw of background) {
      const entry = asObject(raw);
      const kind = firstString(entry.kind) || "unknown";
      const owner = firstString(entry.sessionID);
      const childID = firstString(entry.childSessionID);
      const command = firstString(entry.command);
      // Las entradas de un descendiente las gestiona el hook de ese
      // descendiente; en el padre son solo informativas.
      if (owner && owner !== sessionID) continue;
      if (kind === "subagent" && childID) {
        const child = services.getOrCreateSessionState(childID);
        child.parentID = sessionID;
        child.forkOf = "";
      }
      const key =
        firstString(entry.shellID, childID, entry.path, entry.id) ||
        `${kind}:${command || owner || "work"}`;
      owned.set(key, { kind, childSessionID: childID, command, startedAt: now });
      if (kind === "shell") ownedShells.set(key, { command, startedAt: now });
    }
    state.idleBackground = owned;
    // El snapshot owned es autoritativo: un shell que ya no aparece ha
    // terminado aunque su session.shell.ended se hubiera perdido.
    state.activeShells = ownedShells;
    if (owned.size === 0) hooks.clearParentBackgroundReference(sessionID);
    hooks.noteTreeActivity(sessionID);
    hooks.scheduleTreeReevaluation(sessionID, 0);
  };
}
