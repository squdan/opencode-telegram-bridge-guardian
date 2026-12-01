/*
 * Normalización y detección dinámica de plataformas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El analizador no depende de una variable de configuración: combina el host,
 * las variables del proceso y la forma del workspace. Una plataforma
 * desconocida se conserva como `unknown` y obliga a revisión.
 */

export type PlatformFamily =
  | "posix"
  | "windows"
  | "wsl"
  | "cygwin"
  | "msys"
  | "android"
  | "unknown";

const ALIASES: Record<string, string> = {
  aix: "aix",
  android: "android",
  cygwin: "cygwin",
  darwin: "darwin",
  mac: "darwin",
  macos: "darwin",
  osx: "darwin",
  freebsd: "freebsd",
  haiku: "haiku",
  illumos: "illumos",
  linux: "linux",
  gnu: "linux",
  msys: "msys",
  msys2: "msys",
  mingw: "msys",
  "git-bash": "msys",
  gitbash: "msys",
  netbsd: "netbsd",
  openbsd: "openbsd",
  sunos: "sunos",
  solaris: "sunos",
  termux: "android",
  win: "win32",
  win32: "win32",
  windows: "win32",
  wsl: "wsl",
  wsl2: "wsl",
};

/** Normaliza un nombre de plataforma a un identificador estable. */
export function normalizePlatform(value: string | undefined): string {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  if (!normalized) return "unknown";
  return ALIASES[normalized] || normalized;
}

export function platformFamily(platform: string | undefined): PlatformFamily {
  switch (normalizePlatform(platform)) {
    case "win32":
      return "windows";
    case "wsl":
      return "wsl";
    case "cygwin":
      return "cygwin";
    case "msys":
      return "msys";
    case "android":
      return "android";
    case "aix":
    case "darwin":
    case "freebsd":
    case "haiku":
    case "illumos":
    case "linux":
    case "netbsd":
    case "openbsd":
    case "sunos":
      return "posix";
    default:
      return "unknown";
  }
}

/** Dialecto por defecto de una plataforma cuando la sintaxis no da pistas. */
export function defaultDialectFor(platform: string | undefined): string {
  switch (platformFamily(platform)) {
    case "windows":
      return "cmd";
    case "wsl":
    case "cygwin":
    case "msys":
    case "android":
    case "posix":
      return "posix";
    default:
      return "posix";
  }
}

export type PlatformEnvironment = Record<string, string | undefined>;

/**
 * Detecta la plataforma sin configuración extra. Los marcadores explícitos
 * (WSL, Cygwin, MSYS, Termux) mandan sobre `process.platform`; después se usa
 * la forma del workspace y, por último, el host.
 */
export function detectPlatform(
  host: string | undefined,
  env: PlatformEnvironment = {},
  workspaceRoot = "",
): string {
  const normalizedHost = normalizePlatform(host);
  if (env.WSL_DISTRO_NAME || env.WSL_INTEROP) return "wsl";
  if (/cygwin/i.test(env.OSTYPE || "")) return "cygwin";
  if (env.MSYSTEM) return "msys";
  if (env.TERMUX_VERSION) return "android";
  if (normalizedHost === "android") return "android";
  if (normalizedHost !== "unknown") {
    return normalizedHost;
  }
  if (/^[A-Za-z]:[\\/]/.test(workspaceRoot) || /^\\\\/.test(workspaceRoot)) return "win32";
  if (workspaceRoot.startsWith("/")) return "linux";
  return "unknown";
}

/**
 * Pista de shell del proceso, sin ejecutar nada. `PSModulePath` no es una
 * pista fiable en POSIX: muchos entornos Linux con PowerShell instalado la
 * definen sin que el shell efectivo sea PowerShell.
 */
export function detectShellHint(
  env: PlatformEnvironment = {},
  platform?: string,
): string | undefined {
  if (env.POWERSHELL_DISTRIBUTION_CHANNEL) {
    return /pwsh/i.test(env.POWERSHELL_DISTRIBUTION_CHANNEL) ? "pwsh" : "powershell";
  }
  if (platformFamily(platform) === "windows") {
    if (env.PSModulePath) return "powershell";
    if (env.ComSpec) return "cmd";
  }
  const shell = String(env.SHELL || "").trim();
  if (shell) return shell.split(/[\\/]/).pop()?.toLowerCase() || undefined;
  if (env.ComSpec) return "cmd";
  return undefined;
}

export function isWindowsFamily(platform: string | undefined): boolean {
  return platformFamily(platform) === "windows";
}
