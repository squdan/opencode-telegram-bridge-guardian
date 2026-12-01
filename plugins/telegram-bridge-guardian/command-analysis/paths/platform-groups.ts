/*
 * Grupos de plataformas compartidos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El catálogo, los dialectos y el perfil de plataforma deben usar las mismas
 * listas. Duplicarlas provocaba que una variante quedara fuera de un grupo y
 * que el mismo comando se comportara distinto según el módulo que lo mirara.
 */

/** Windows nativo (cmd.exe y PowerShell de Windows). */
export const WINDOWS_PLATFORMS: string[] = ["win32", "windows"];

/** MSYS2 / Git Bash. */
export const MSYS_PLATFORMS: string[] = ["msys"];

/** Cygwin. */
export const CYGWIN_PLATFORMS: string[] = ["cygwin"];

/** WSL y distribuciones Linux dentro de Windows. */
export const WSL_PLATFORMS: string[] = ["wsl"];

/** Linux nativo y WSL para herramientas que existen en ambos. */
export const LINUX_PLATFORMS: string[] = ["linux", "wsl"];

/** macOS. */
export const DARWIN_PLATFORMS: string[] = ["darwin"];

/** Familia BSD, incluido macOS para variantes compatibles. */
export const BSD_PLATFORMS: string[] = ["freebsd", "openbsd", "netbsd", "darwin"];

/** Android y Termux. */
export const ANDROID_PLATFORMS: string[] = ["android"];

/**
 * Plataformas donde un shell POSIX puede ejecutarse de forma nativa. Incluye
 * WSL, Cygwin y MSYS, pero no Windows nativo.
 */
export const POSIX_NATIVE_PLATFORMS: string[] = [
  "linux",
  "darwin",
  "freebsd",
  "openbsd",
  "netbsd",
  "sunos",
  "illumos",
  "aix",
  "haiku",
  "android",
  "wsl",
  "cygwin",
  "msys",
];

/**
 * Plataformas donde el dialecto POSIX se ofrece como candidato. En Windows
 * nativo puede tratarse de Git Bash u otro shell POSIX invocado desde cmd.
 */
export const POSIX_PLATFORMS: string[] = [...POSIX_NATIVE_PLATFORMS, "win32", "windows"];

/** Todas las plataformas conocidas. */
export const ALL_PLATFORMS: string[] = [...POSIX_PLATFORMS];

/** Plataformas donde cmd.exe puede ejecutarse. */
export const CMD_PLATFORMS: string[] = [
  ...WINDOWS_PLATFORMS,
  ...MSYS_PLATFORMS,
  ...CYGWIN_PLATFORMS,
];
