/*
 * Resolución de scripts de proyecto.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El analizador recibe un mapa nombre -> cuerpo. Este servicio lo construye a
 * partir de manifiestos del proyecto. Añadir otro ecosistema es registrar un
 * proveedor, no cambiar el analizador.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { asObject } from "../../shared/text";

export type ProjectScripts = {
  scripts: Record<string, string>;
  known: boolean;
};

export type ProjectScriptProvider = {
  id: string;
  manifest: string;
  read(directory: string): ProjectScripts | null;
};

type CacheEntry = {
  mtimeMs: number;
  size: number;
  scripts: Record<string, string>;
};

function readJsonScripts(
  directory: string,
  manifest: string,
  key: string,
): ProjectScripts | null {
  const file = path.join(directory, manifest);
  try {
    const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    const parsed = asObject(JSON.parse(raw));
    const scripts: Record<string, string> = {};
    for (const [name, value] of Object.entries(asObject(parsed[key]))) {
      if (typeof value === "string") scripts[name] = value;
    }
    return { scripts, known: true };
  } catch {
    return null;
  }
}

export const NPM_SCRIPTS: ProjectScriptProvider = {
  id: "npm",
  manifest: "package.json",
  read(directory) {
    return readJsonScripts(directory, "package.json", "scripts");
  },
};

export const COMPOSER_SCRIPTS: ProjectScriptProvider = {
  id: "composer",
  manifest: "composer.json",
  read(directory) {
    return readJsonScripts(directory, "composer.json", "scripts");
  },
};

export const DEFAULT_PROVIDERS: readonly ProjectScriptProvider[] = [
  NPM_SCRIPTS,
  COMPOSER_SCRIPTS,
];

export function createProjectScriptResolver(
  workspaceRoot: string,
  providers: readonly ProjectScriptProvider[] = DEFAULT_PROVIDERS,
) {
  const cache = new Map<string, CacheEntry>();
  const root = path.resolve(workspaceRoot);

  function readAt(directory: string): ProjectScripts | null {
    for (const provider of providers) {
      const file = path.join(directory, provider.manifest);
      try {
        const stat = fs.statSync(file);
        const cached = cache.get(file);
        if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
          return { scripts: cached.scripts, known: true };
        }
        const result = provider.read(directory);
        if (!result) continue;
        if (cache.size > 20) cache.clear();
        cache.set(file, {
          mtimeMs: stat.mtimeMs,
          size: stat.size,
          scripts: result.scripts,
        });
        return result;
      } catch {
        // Sin manifiesto en este nivel.
      }
    }
    return null;
  }

  return function resolve(start?: string): ProjectScripts {
    let current = start && path.isAbsolute(start) ? path.resolve(start) : root;
    if (current !== root && !current.startsWith(`${root}${path.sep}`)) current = root;
    while (true) {
      const result = readAt(current);
      if (result) return result;
      if (current === root) break;
      const parent = path.dirname(current);
      if (parent === current || !parent.startsWith(`${root}${path.sep}`)) break;
      current = parent;
    }
    return { scripts: {}, known: false };
  };
}
