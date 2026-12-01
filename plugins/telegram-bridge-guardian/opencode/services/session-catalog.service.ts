/*
 * Catálogo de sesiones raíz recientes para /sessions y la hidratación inicial.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as path from "node:path";
import { CONFIG } from "../../shared/config";
import { firstString } from "../../shared/text";
import type { SessionCatalogServices } from "../../kernel/plugin-services";
import { toItems } from "../adapters/pagination";
import { isDirectoryInsideWorkspace } from "./session-workspace.service";

export type RecentRootSession = {
  sessionID: string;
  title: string;
  createdAt: string;
  directory?: string;
  workspaceLabel: string;
  insideWorkspace: boolean;
};

export type SessionCatalogOptions = {
  /** `current` limita al workspace del plugin; `all` incluye otros. */
  scope?: "current" | "all";
};

/**
 * Recorre las páginas de sesiones raíz no archivadas y las ordena por fecha de
 * creación. La API ordena por actividad, por eso no se usa directamente.
 */
export async function listRecentRootSessions(
  services: SessionCatalogServices,
  options: SessionCatalogOptions = {},
): Promise<RecentRootSession[]> {
  if (typeof services.ctx?.session?.list !== "function") {
    throw new Error("ctx.session.list no está disponible en este runtime");
  }

  const collected: RecentRootSession[] = [];
  const seenIDs = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  const pageSize = 50;
  // La ordenación por fecha de creación puede requerir varias páginas porque
  // la API ordena por actividad. El límite es configurable para acotar coste.
  const maxPages = CONFIG.MAX_SESSION_LIST_PAGES;

  for (let pageNumber = 0; pageNumber < maxPages; pageNumber++) {
    const page: any = await services.ctx.session.list({
      ...(cursor ? { cursor } : { directory: services.workspaceRoot }),
      limit: pageSize,
      order: "desc",
      parentID: null,
      archived: false,
    });
    const entries = toItems(page);

    for (const entry of entries) {
      const sessionID = firstString(entry?.id, entry?.sessionID);
      if (!sessionID || seenIDs.has(sessionID)) continue;
      // Si la API no aplicó `parentID: null`, no listar subagentes como raíces.
      if (firstString(entry?.parentID, entry?.session?.parentID)) continue;
      seenIDs.add(sessionID);
      const directory = firstString(
        entry?.location?.directory,
        entry?.directory,
        entry?.session?.location?.directory,
      );
      const subpath = firstString(entry?.subpath, entry?.session?.subpath);
      const resolvedDirectory = directory
        ? path.resolve(directory, subpath || ".")
        : "";
      const insideWorkspace = resolvedDirectory
        ? isDirectoryInsideWorkspace(services.workspaceRoot, resolvedDirectory)
        : true;
      collected.push({
        sessionID,
        title: firstString(entry?.title, entry?.slug, "Sesión sin título"),
        createdAt: services.formatter.sessionCreatedAt(entry),
        ...(resolvedDirectory ? { directory: resolvedDirectory } : {}),
        workspaceLabel: resolvedDirectory || "workspace no verificado",
        insideWorkspace,
      });
    }

    if (Array.isArray(page) || entries.length < pageSize) break;
    const nextCursor = firstString(page?.cursor?.next, page?.nextCursor, page?.data?.cursor?.next);
    if (!nextCursor || seenCursors.has(nextCursor)) break;
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  collected.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
  const scoped =
    options.scope === "all"
      ? collected
      : collected.filter((entry) => entry.insideWorkspace);
  const limited = scoped.slice(0, CONFIG.MAX_LISTED_SESSIONS);
  for (const entry of limited) {
    services.knownRootSessions.set(entry.sessionID, entry);
    services.confirmedRootSessionIDs.add(entry.sessionID);
  }
  return limited;
}
