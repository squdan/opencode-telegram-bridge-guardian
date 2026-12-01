/*
 * Aislamiento de sesiones por workspace.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Un servidor OpenCode puede atender varios directorios. Sin esta comprobación,
 * los eventos de un proyecto podían notificarse en el Telegram de otro y
 * `session.viewed` podía convertir en activa una sesión ajena, saltándose la
 * validación que ya aplica /use.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { firstString } from "../../shared/text";
import type { PluginServices } from "../../kernel/plugin-services";

const CACHE_TTL_MS = 30000;
const MAX_CACHE_ENTRIES = 500;

function resolveReal(value: string): string {
  try {
    return fs.realpathSync(path.resolve(value));
  } catch {
    return path.resolve(value);
  }
}

export function isDirectoryInsideWorkspace(workspaceRoot: string, directory: string): boolean {
  if (!directory) return true; // Sin información verificable no se puede negar.
  const root = resolveReal(workspaceRoot || ".");
  const target = resolveReal(directory);
  const relative = path.relative(root, target);
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))
  );
}

export type SessionWorkspaceGuard = {
  isAllowed: (sessionID: string) => Promise<boolean>;
  forget: (sessionID: string) => void;
};

export function createSessionWorkspaceGuard(services: PluginServices): SessionWorkspaceGuard {
  const cache = new Map<string, { allowed: boolean; at: number; directory: string }>();
  const warned = new Set<string>();

  function prune(now: number): void {
    if (cache.size <= MAX_CACHE_ENTRIES) return;
    for (const [sessionID, entry] of cache) {
      if (now - entry.at > CACHE_TTL_MS) cache.delete(sessionID);
      if (cache.size <= MAX_CACHE_ENTRIES) break;
    }
    while (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (!oldest) break;
      cache.delete(oldest);
    }
  }

  async function isAllowed(sessionID: string): Promise<boolean> {
    if (!sessionID) return false;
    const now = Date.now();
    const cached = cache.get(sessionID);
    if (cached && now - cached.at < CACHE_TTL_MS) return cached.allowed;

    const state = services.sessionStatesByID.get(sessionID);
    // `getOrCreateSessionState` inicializa `directory` con el workspace del
    // plugin antes de conocer la ubicación real. Solo se confía en el valor si
    // procede de una consulta a OpenCode.
    let directory = state?.infoFetchedAt ? state.directory : "";
    if (!directory && typeof services.ctx?.session?.get !== "function") {
      directory = state?.directory || "";
    }

    if (!directory && typeof services.ctx?.session?.get === "function") {
      try {
        const info: any = await services.ctx.session.get({ sessionID });
        const returnedID = firstString(info?.id, info?.sessionID, info?.data?.id, info?.data?.sessionID);
        if (returnedID && returnedID !== sessionID) {
          // No se acepta información de una sesión distinta.
          directory = "";
        } else {
          directory = firstString(
            info?.location?.directory,
            info?.data?.location?.directory,
          );
          const subpath = firstString(info?.subpath, info?.data?.subpath);
          if (directory && subpath) directory = path.resolve(directory, subpath);
        }
      } catch (error) {
        if (!warned.has(sessionID)) {
          warned.add(sessionID);
          services.logger.error(
            `No se pudo verificar el workspace de la sesión ${sessionID}; se aplicará la comprobación cuando haya más datos:`,
            error,
          );
        }
      }
    }

    const allowed = isDirectoryInsideWorkspace(services.workspaceRoot, directory);
    // Sin ubicación verificable no se cachea un `true`: el siguiente evento
    // vuelve a intentar resolverla en lugar de confiar indefinidamente.
    if (directory) cache.set(sessionID, { allowed, at: now, directory });
    prune(now);
    if (!allowed) {
      services.logger.warn(
        `Sesión ${sessionID} ignorada: pertenece a otro workspace (${directory}).`,
      );
    }
    return allowed;
  }

  function forget(sessionID: string): void {
    cache.delete(sessionID);
    warned.delete(sessionID);
  }

  return { isAllowed, forget };
}
