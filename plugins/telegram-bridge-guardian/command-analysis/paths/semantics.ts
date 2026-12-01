/*
 * Semántica de rutas por plataforma.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El analizador no debe asumir el sistema anfitrión. Una ruta `C:\...` se
 * interpreta con `win32`; una ruta `/...` con POSIX. WSL, Cygwin y MSYS
 * conservan su forma nativa y, además, declaran equivalencias explícitas.
 */
import * as path from "node:path";
import { normalizePlatform } from "./platform";

export type Platform = string;

export type PathStyle = "posix" | "win32";

export type PathSemantics = {
  readonly id: string;
  readonly style: PathStyle;
  readonly sep: string;
  readonly pathListSeparator: string;
  readonly caseInsensitive: boolean;
  isAbsolute(value: string): boolean;
  /** `C:foo`, `\foo`, `\\server\share` o `/foo`, según el estilo. */
  isRooted(value: string): boolean;
  isUnc(value: string): boolean;
  isDevicePath(value: string): boolean;
  /** Formas equivalentes de la misma ruta (WSL/Cygwin/MSYS). */
  aliases(value: string): string[];
  resolve(...parts: string[]): string;
  join(...parts: string[]): string;
  relative(from: string, to: string): string;
  dirname(value: string): string;
  basename(value: string): string;
  rootOf(value: string): string;
  normalize(value: string): string;
  normalizeCase(value: string): string;
};

type SemanticsOptions = {
  style: PathStyle;
  pathListSeparator: string;
  caseInsensitive: boolean;
  aliases?: (value: string) => string[];
};

function driveToPosix(value: string, prefix: (letter: string) => string): string | null {
  const drive = value.match(/^([A-Za-z]):[\\/](.*)$/);
  if (!drive) return null;
  return `${prefix(drive[1]!.toLowerCase())}/${drive[2]!.replace(/\\/g, "/")}`;
}

function posixToDrive(value: string, pattern: RegExp): string | null {
  const match = value.match(pattern);
  if (!match) return null;
  return `${match[1]!.toUpperCase()}:\\${match[2]!.replace(/\//g, "\\")}`;
}

function wslAliases(value: string): string[] {
  const toPosix = driveToPosix(value, (letter) => `/mnt/${letter}`);
  if (toPosix) return [value, toPosix];
  const toWindows = posixToDrive(value, /^\/mnt\/([a-z])\/(.*)$/i);
  return toWindows ? [value, toWindows] : [value];
}

function cygwinAliases(value: string): string[] {
  const toPosix = driveToPosix(value, (letter) => `/cygdrive/${letter}`);
  if (toPosix) return [value, toPosix];
  const toWindows = posixToDrive(value, /^\/cygdrive\/([a-z])\/(.*)$/i);
  return toWindows ? [value, toWindows] : [value];
}

function msysAliases(value: string): string[] {
  const toPosix = driveToPosix(value, (letter) => `/${letter}`);
  if (toPosix) return [value, toPosix];
  const toWindows = posixToDrive(value, /^\/([a-z])\/(.*)$/i);
  return toWindows ? [value, toWindows] : [value];
}

/**
 * Contrato mínimo que necesitan las semánticas de ruta. Se deriva de
 * `typeof path` para no depender de `path.PlatformPath`, que deja de existir
 * en las versiones recientes de `@types/node`.
 */
type PathImplementation = Pick<
  typeof path,
  "sep" | "isAbsolute" | "resolve" | "join" | "relative" | "dirname" | "basename" | "parse" | "normalize"
>;

function createSemantics(
  id: string,
  implementation: PathImplementation,
  options: SemanticsOptions,
): PathSemantics {
  return {
    id,
    style: options.style,
    sep: implementation.sep,
    pathListSeparator: options.pathListSeparator,
    caseInsensitive: options.caseInsensitive,
    isAbsolute: (value) => implementation.isAbsolute(value),
    isRooted: (value) => {
      const text = String(value || "");
      if (options.style === "win32") {
        return implementation.isAbsolute(text) || /^[A-Za-z]:/.test(text) || /^[\\/]/.test(text);
      }
      return text.startsWith("/");
    },
    isUnc: (value) => options.style === "win32" && /^\\\\[^\\?]/.test(String(value || "")),
    isDevicePath: (value) => options.style === "win32" && /^\\\\[.?]\\/.test(String(value || "")),
    aliases: options.aliases || ((value) => [value]),
    resolve: (...parts) => implementation.resolve(...parts),
    join: (...parts) => implementation.join(...parts),
    relative: (from, to) => implementation.relative(from, to),
    dirname: (value) => implementation.dirname(value),
    basename: (value) => implementation.basename(value),
    rootOf: (value) => implementation.parse(value).root,
    normalize: (value) => implementation.normalize(value),
    normalizeCase: (value) => (options.caseInsensitive ? value.toLowerCase() : value),
  };
}

export const POSIX_PATH_SEMANTICS = createSemantics("posix", path.posix, {
  style: "posix",
  pathListSeparator: ":",
  caseInsensitive: false,
});
export const WIN32_PATH_SEMANTICS = createSemantics("win32", path.win32, {
  style: "win32",
  pathListSeparator: ";",
  caseInsensitive: true,
});
export const WSL_PATH_SEMANTICS = createSemantics("wsl", path.posix, {
  style: "posix",
  pathListSeparator: ":",
  caseInsensitive: false,
  aliases: wslAliases,
});
export const CYGWIN_PATH_SEMANTICS = createSemantics("cygwin", path.posix, {
  style: "posix",
  pathListSeparator: ":",
  caseInsensitive: false,
  aliases: cygwinAliases,
});
export const MSYS_PATH_SEMANTICS = createSemantics("msys", path.posix, {
  style: "posix",
  pathListSeparator: ":",
  caseInsensitive: false,
  aliases: msysAliases,
});

const BY_PLATFORM: Record<string, PathSemantics> = {
  aix: POSIX_PATH_SEMANTICS,
  darwin: POSIX_PATH_SEMANTICS,
  freebsd: POSIX_PATH_SEMANTICS,
  openbsd: POSIX_PATH_SEMANTICS,
  netbsd: POSIX_PATH_SEMANTICS,
  sunos: POSIX_PATH_SEMANTICS,
  illumos: POSIX_PATH_SEMANTICS,
  haiku: POSIX_PATH_SEMANTICS,
  linux: POSIX_PATH_SEMANTICS,
  android: POSIX_PATH_SEMANTICS,
  wsl: WSL_PATH_SEMANTICS,
  cygwin: CYGWIN_PATH_SEMANTICS,
  msys: MSYS_PATH_SEMANTICS,
  win32: WIN32_PATH_SEMANTICS,
  windows: WIN32_PATH_SEMANTICS,
};

export function pathSemanticsFor(platform: string | undefined): PathSemantics {
  return BY_PLATFORM[normalizePlatform(platform)] || POSIX_PATH_SEMANTICS;
}

/** Una plataforma desconocida se analiza con POSIX y se marca como revisable. */
export function isKnownPlatform(platform: string | undefined): boolean {
  return Boolean(platform && BY_PLATFORM[normalizePlatform(platform)]);
}
