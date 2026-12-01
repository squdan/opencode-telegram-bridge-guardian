/*
 * Perfil de plataforma.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Centraliza las peculiaridades del sistema operativo que no son sintaxis de
 * shell: semántica de rutas, separador de listas, sufijos de ejecutable,
 * dialecto por defecto y variables de directorios del usuario. Los dialectos y
 * el catálogo consumen este perfil en lugar de repetir listas.
 */
import {
  defaultDialectFor,
  normalizePlatform,
  platformFamily,
  type PlatformFamily,
} from "./platform";
import { pathSemanticsFor, type PathSemantics } from "./semantics";
import {
  ANDROID_PLATFORMS,
  BSD_PLATFORMS,
  CYGWIN_PLATFORMS,
  DARWIN_PLATFORMS,
  MSYS_PLATFORMS,
  POSIX_NATIVE_PLATFORMS,
  WINDOWS_PLATFORMS,
  WSL_PLATFORMS,
} from "./platform-groups";

export type PlatformProfile = {
  /** Identificador normalizado (`win32`, `linux`, `wsl`...). */
  id: string;
  family: PlatformFamily;
  pathSemantics: PathSemantics;
  pathListSeparator: string;
  /** Sufijos ejecutables que se pueden omitir al resolver un comando. */
  executableSuffixes: string[];
  defaultDialect: string;
  /** Variables que apuntan al home del usuario. */
  homeVars: string[];
  /** Variables de configuración o datos del usuario. */
  configVars: string[];
  /** Variables de directorios temporales. */
  tempVars: string[];
  /** Shells que se ofrecen por defecto en esta plataforma. */
  defaultShells: string[];
  /** Plataformas que comparten este perfil. */
  platforms: string[];
};

const WINDOWS_HOME = [
  "%USERPROFILE%",
  "$env:USERPROFILE",
  "%HOMEDRIVE%%HOMEPATH%",
  "%HOMEPATH%",
];
const WINDOWS_CONFIG = ["%APPDATA%", "$env:APPDATA", "%LOCALAPPDATA%", "$env:LOCALAPPDATA%"];
const WINDOWS_TEMP = ["%TEMP%", "%TMP%", "$env:TEMP", "$env:TMP"];
const WINDOWS_SUFFIXES = [".exe", ".cmd", ".bat", ".com", ".ps1"];

const POSIX_HOME = ["$HOME", "${HOME}", "$env:HOME"];
const POSIX_CONFIG = [
  "$XDG_CONFIG_HOME",
  "${XDG_CONFIG_HOME}",
  "$XDG_DATA_HOME",
  "${XDG_DATA_HOME}",
  "$XDG_CACHE_HOME",
  "${XDG_CACHE_HOME}",
];
const POSIX_TEMP = ["$TMPDIR", "${TMPDIR}", "$env:TMPDIR"];
const ANDROID_EXTRA = ["$PREFIX", "${PREFIX}", "$env:PREFIX"];

/** Variables que representan un directorio del usuario y no del workspace. */
export const USER_DIRECTORY_VARS: string[] = [
  ...new Set([
    ...WINDOWS_HOME,
    ...WINDOWS_CONFIG,
    ...WINDOWS_TEMP,
    ...POSIX_HOME,
    ...POSIX_CONFIG,
    ...POSIX_TEMP,
    ...ANDROID_EXTRA,
  ]),
];

function profile(
  id: string,
  family: PlatformFamily,
  platforms: string[],
  options: {
    suffixes?: string[];
    defaultShells: string[];
    homeVars: string[];
    configVars: string[];
    tempVars: string[];
  },
): PlatformProfile {
  const pathSemantics = pathSemanticsFor(id);
  return {
    id,
    family,
    pathSemantics,
    pathListSeparator: pathSemantics.pathListSeparator,
    executableSuffixes: options.suffixes ?? [],
    defaultDialect: defaultDialectFor(id),
    homeVars: options.homeVars,
    configVars: options.configVars,
    tempVars: options.tempVars,
    defaultShells: options.defaultShells,
    platforms,
  };
}

const POSIX_SHELLS = ["posix", "fish", "csh", "nushell"];
const WINDOWS_SHELLS = ["cmd", "powershell", "pwsh"];
const CROSS_SHELLS = [...POSIX_SHELLS, "pwsh"];

const PROFILES: Record<string, PlatformProfile> = {
  win32: profile("win32", "windows", WINDOWS_PLATFORMS, {
    suffixes: WINDOWS_SUFFIXES,
    defaultShells: WINDOWS_SHELLS,
    homeVars: WINDOWS_HOME,
    configVars: WINDOWS_CONFIG,
    tempVars: WINDOWS_TEMP,
  }),
  wsl: profile("wsl", "wsl", WSL_PLATFORMS, {
    defaultShells: CROSS_SHELLS,
    homeVars: [...POSIX_HOME, ...WINDOWS_HOME],
    configVars: [...POSIX_CONFIG, ...WINDOWS_CONFIG],
    tempVars: [...POSIX_TEMP, ...WINDOWS_TEMP],
  }),
  cygwin: profile("cygwin", "cygwin", CYGWIN_PLATFORMS, {
    suffixes: WINDOWS_SUFFIXES,
    defaultShells: CROSS_SHELLS,
    homeVars: [...POSIX_HOME, ...WINDOWS_HOME],
    configVars: [...POSIX_CONFIG, ...WINDOWS_CONFIG],
    tempVars: [...POSIX_TEMP, ...WINDOWS_TEMP],
  }),
  msys: profile("msys", "msys", MSYS_PLATFORMS, {
    suffixes: WINDOWS_SUFFIXES,
    defaultShells: CROSS_SHELLS,
    homeVars: [...POSIX_HOME, ...WINDOWS_HOME],
    configVars: [...POSIX_CONFIG, ...WINDOWS_CONFIG],
    tempVars: [...POSIX_TEMP, ...WINDOWS_TEMP],
  }),
  android: profile("android", "android", ANDROID_PLATFORMS, {
    defaultShells: ["posix", "fish"],
    homeVars: [...POSIX_HOME, ...ANDROID_EXTRA],
    configVars: POSIX_CONFIG,
    tempVars: POSIX_TEMP,
  }),
  darwin: profile("darwin", "posix", DARWIN_PLATFORMS, {
    defaultShells: POSIX_SHELLS,
    homeVars: POSIX_HOME,
    configVars: POSIX_CONFIG,
    tempVars: POSIX_TEMP,
  }),
  linux: profile("linux", "posix", ["linux"], {
    defaultShells: POSIX_SHELLS,
    homeVars: POSIX_HOME,
    configVars: POSIX_CONFIG,
    tempVars: POSIX_TEMP,
  }),
  unknown: profile("unknown", "unknown", [], {
    defaultShells: ["posix"],
    homeVars: POSIX_HOME,
    configVars: POSIX_CONFIG,
    tempVars: POSIX_TEMP,
  }),
};

// Las familias BSD comparten el perfil POSIX, pero conservan su id.
for (const platform of [...BSD_PLATFORMS, ...POSIX_NATIVE_PLATFORMS]) {
  const normalized = normalizePlatform(platform);
  if (!PROFILES[normalized]) {
    PROFILES[normalized] = profile(normalized, platformFamily(normalized), [normalized], {
      defaultShells: POSIX_SHELLS,
      homeVars: POSIX_HOME,
      configVars: POSIX_CONFIG,
      tempVars: POSIX_TEMP,
    });
  }
}

/** Devuelve el perfil de una plataforma; desconocida cae a POSIX fail-closed. */
export function platformProfileFor(platform: string | undefined): PlatformProfile {
  const normalized = normalizePlatform(platform);
  return PROFILES[normalized] || PROFILES.unknown!;
}

/** Sufijos ejecutables que se pueden omitir en la plataforma indicada. */
export function executableSuffixesFor(platform: string | undefined): string[] {
  return platformProfileFor(platform).executableSuffixes;
}

function stripQuotes(value: string): string {
  return String(value || "")
    .trim()
    .replace(/^['"]|['"]$/g, "");
}

/**
 * `%APPDATA%\x`, `$XDG_CONFIG_HOME/x`, `%TEMP%` o `$PREFIX/bin` son
 * directorios del usuario, no rutas relativas al workspace.
 */
export function isUserDirectoryValue(value: string): boolean {
  const trimmed = stripQuotes(value);
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return USER_DIRECTORY_VARS.some((variable) => {
    const candidate = variable.toLowerCase();
    return (
      lower === candidate ||
      lower.startsWith(`${candidate}/`) ||
      lower.startsWith(`${candidate}\\`)
    );
  });
}
