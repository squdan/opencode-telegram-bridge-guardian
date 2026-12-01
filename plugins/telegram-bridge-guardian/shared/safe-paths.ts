/*
 * Rutas adicionales de confianza para el análisis de permisos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Una ruta segura amplía el workspace a efectos de contención: deja de contar
 * como `outside.workspace`. No concede permisos por sí sola ni relaja el resto
 * de capacidades, la política determinista o el análisis del LLM.
 */
import * as fs from "node:fs";
import * as path from "node:path";

export type IgnoredSafePath = {
  value: string;
  reason: string;
};

export type SafePathResolution = {
  roots: string[];
  ignored: IgnoredSafePath[];
};

/** Separa la lista de `GUARDIAN_SAFE_PATHS` por comas o saltos de línea. */
export function parseSafePathList(value: string | undefined): string[] {
  return String(value || "")
    .split(/[,\n]/)
    .map((item) => item.trim().replace(/^['"]|['"]$/g, ""))
    .filter(Boolean);
}

function stripQuotes(value: string): string {
  return value.trim().replace(/^['"]|['"]$/g, "");
}

function isRootPath(value: string): boolean {
  return path.parse(value).root === value;
}

type PathNormalization = {
  value: string;
  error?: string;
};

/**
 * Acepta rutas nativas y, en WSL, rutas de unidad de Windows como
 * `C:\proyecto`, que se traducen a `/mnt/c/proyecto`. Las rutas UNC de Windows
 * no se traducen: dentro de WSL deben usarse las rutas Linux nativas.
 */
export function normalizeConfiguredPath(value: string): PathNormalization {
  if (/^~($|[\\/])/.test(value)) {
    return {
      value,
      error: "usa una ruta absoluta; ~ no se expande en la configuración",
    };
  }
  if (process.platform === "win32") return { value };
  if (/^\\\\/.test(value)) {
    return {
      value,
      error: "es una ruta UNC de Windows; usa la ruta nativa de WSL (por ejemplo /home/... o /tmp/...)",
    };
  }
  const drive = value.match(/^([A-Za-z]):[\\/](.*)$/);
  if (!drive) return { value };
  const mount = `/mnt/${drive[1]!.toLowerCase()}`;
  if (!fs.existsSync(mount)) {
    return {
      value,
      error: `la unidad ${drive[1]!.toUpperCase()}: no está montada en ${mount}`,
    };
  }
  return { value: `${mount}/${drive[2]!.replace(/\\/g, "/")}` };
}

type WildcardPath = {
  base: string;
  error?: string;
};

/** Solo se admite `*`/`**` al final, como marca de subárbol recursivo. */
function extractWildcardBase(value: string): WildcardPath {
  const trailing = value.match(/^(.*?)[\\/]\*{1,2}$/);
  if (trailing) return { base: trailing[1]! };
  if (/[*?[\]{}]/.test(value)) {
    return {
      base: value,
      error: "solo se permite un * o ** al final de la ruta base",
    };
  }
  return { base: value };
}

/** Resuelve la raíz existente sin ampliarla a su ancestro si no existe. */
function canonicalRoot(value: string): string {
  const resolved = path.resolve(value);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

/**
 * Valida y normaliza las rutas configuradas. Se ignoran entradas relativas,
 * `~`, comodines y raíces de sistema; nunca se amplía una ruta inexistente a
 * su directorio padre, porque eso convertiría un error tipográfico en una
 * confianza mucho mayor de la solicitada.
 */
export function resolveSafeRoots(
  entries: readonly string[],
  options: { workspaceRoot?: string } = {},
): SafePathResolution {
  const roots: string[] = [];
  const ignored: IgnoredSafePath[] = [];
  const seen = new Set<string>();

  for (const raw of entries) {
    const value = stripQuotes(raw);
    if (!value) continue;
    if (value === "~" || value.startsWith("~/") || value.startsWith("~\\")) {
      ignored.push({ value, reason: "usa ~; indica una ruta absoluta" });
      continue;
    }
    const wildcard = extractWildcardBase(value);
    if (wildcard.error) {
      ignored.push({ value, reason: wildcard.error });
      continue;
    }
    const normalized = normalizeConfiguredPath(wildcard.base);
    if (normalized.error) {
      ignored.push({ value, reason: normalized.error });
      continue;
    }
    if (!path.isAbsolute(normalized.value)) {
      ignored.push({ value, reason: "no es una ruta absoluta" });
      continue;
    }
    const resolved = canonicalRoot(normalized.value);
    if (isRootPath(resolved)) {
      ignored.push({ value, reason: "es una raíz de sistema y ampliaría la confianza a todo" });
      continue;
    }
    try {
      if (!fs.statSync(resolved).isDirectory()) {
        ignored.push({ value, reason: "no es un directorio" });
        continue;
      }
    } catch {
      // Puede crearse más tarde; no se amplía a su ancestro.
    }
    if (options.workspaceRoot && resolved === canonicalRoot(options.workspaceRoot)) {
      ignored.push({ value, reason: "ya es el workspace principal" });
      continue;
    }
    const key = process.platform === "win32" ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    roots.push(resolved);
  }

  return { roots, ignored };
}

/**
 * Comprueba contención contra una raíz canonicalizada. El llamador debe pasar
 * el objetivo ya resuelto (`realpath`) cuando quiera impedir que un symlink
 * escape de la raíz.
 */
export function isInsideRoot(target: string, root: string): boolean {
  const resolvedRoot = canonicalRoot(root);
  if (isRootPath(resolvedRoot)) return true;
  const relative = path.relative(resolvedRoot, path.resolve(target));
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))
  );
}
