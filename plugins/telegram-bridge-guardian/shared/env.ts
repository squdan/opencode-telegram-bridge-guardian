/*
 * Entorno mínimo para procesos hijos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * `execFile` hereda todo el entorno del proceso OpenCode, incluidos el token
 * del bot, la clave de OpenCode Go y la contraseña del servidor local. Un
 * binario `git`/`opencode` malicioso en PATH o un repositorio no confiable
 * podría exfiltrarlos. Los procesos auxiliares no necesitan esos secretos.
 */

const SAFE_ENV_KEYS = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TERM",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
  "TMPDIR",
  "TEMP",
  "TMP",
  // Windows / WSL
  "SystemRoot",
  "SystemDrive",
  "ComSpec",
  "PATHEXT",
  "WINDIR",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
] as const;

export function minimalChildEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of SAFE_ENV_KEYS) {
    const value = process.env[key];
    if (typeof value === "string" && value) env[key] = value;
  }
  return { ...env, ...extra };
}
