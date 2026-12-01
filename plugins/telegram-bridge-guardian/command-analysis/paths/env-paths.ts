/*
 * Expansión controlada de variables de entorno que contienen rutas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El analizador no debe tratar `$HOME/...` como una ruta opaca si puede
 * resolverla y comprobar su contención. Solo se expanden variables cuyo valor
 * es una ruta y cuyo nombre no parece una credencial. Las variables
 * desconocidas, las listas (`PATH`) y las sustituciones de comandos siguen
 * siendo dinámicas y se revisan como tales.
 */

export type EnvPathFailure = "dynamic" | "secret" | "unresolved" | "path-list";

export type EnvPathResult =
  | { ok: true; value: string; variables: string[] }
  | { ok: false; reason: EnvPathFailure; variable?: string };

export type EnvPathOptions = {
  env?: Readonly<Record<string, string | undefined>>;
  home?: string;
  depth?: number;
};

const MAX_DEPTH = 4;

/**
 * Variables cuyo valor es una ruta por convención. El resto solo se expande si
 * su valor también parece una ruta y su nombre no es sensible.
 */
const PATH_VARIABLES = new Set([
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "HOMESHARE",
  "PWD",
  "OLDPWD",
  "TMPDIR",
  "TMP",
  "TEMP",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "XDG_STATE_HOME",
  "XDG_RUNTIME_DIR",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "PROGRAMW6432",
  "SYSTEMROOT",
  "WINDIR",
  "ONEDRIVE",
]);

const SECRET_TOKENS = new Set([
  "TOKEN",
  "SECRET",
  "PASSWORD",
  "PASSWD",
  "PASS",
  "KEY",
  "APIKEY",
  "CREDENTIAL",
  "CREDENTIALS",
  "AUTH",
  "COOKIE",
  "SESSION",
  "PRIVATE",
  "CERT",
  "BEARER",
  "SIGNATURE",
]);

function isSecretVariable(name: string): boolean {
  return name
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean)
    .some((token) => SECRET_TOKENS.has(token));
}

function looksLikePath(value: string): boolean {
  const text = String(value || "").trim();
  if (!text) return false;
  if (text.startsWith("/") || text.startsWith("\\") || text.startsWith("~")) return true;
  if (/^[A-Za-z]:[\\/]/.test(text)) return true;
  if (/^[A-Za-z]:$/.test(text)) return true;
  if (/^\\\\/.test(text)) return true;
  return text.includes("/") || text.includes("\\");
}

function isPathList(value: string): boolean {
  return /(?:^|[^\\])\$PATH\b|\$\{PATH\}|%PATH%|\$env:PATH/i.test(value);
}

function readVariable(
  name: string,
  options: EnvPathOptions,
): { ok: true; value: string } | { ok: false; reason: EnvPathFailure } {
  const env = options.env || {};
  const upper = name.toUpperCase();
  if (upper === "PATH") return { ok: false, reason: "path-list" };
  if (isSecretVariable(upper)) return { ok: false, reason: "secret" };

  if (upper === "HOME" && options.home) {
    return { ok: true, value: options.home };
  }

  const raw = env[name] ?? env[upper] ?? env[name.toLowerCase()];
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    if (upper === "USERPROFILE" && options.home) {
      return { ok: true, value: options.home };
    }
    return { ok: false, reason: "unresolved" };
  }
  const value = String(raw);
  if (!PATH_VARIABLES.has(upper) && !looksLikePath(value)) {
    return { ok: false, reason: "unresolved" };
  }
  return { ok: true, value };
}

function expandText(text: string, options: EnvPathOptions, depth: number): EnvPathResult {
  if (depth > MAX_DEPTH) return { ok: false, reason: "unresolved" };
  if (/`|\$\(/.test(text)) return { ok: false, reason: "dynamic" };
  if (isPathList(text)) return { ok: false, reason: "path-list" };
  if (/\$\{[^}]*[:=+\-?][^}]*\}/.test(text)) {
    return { ok: false, reason: "unresolved" };
  }

  const variables: string[] = [];
  let failure: EnvPathFailure | null = null;
  let failureVariable: string | undefined;

  const replaced = text.replace(
    /\$\{([^}]+)\}|\$env:([A-Za-z_][A-Za-z0-9_]*)|\$([A-Za-z_][A-Za-z0-9_]*)|\%([A-Za-z_][A-Za-z0-9_()]*)\%/g,
    (match, braced: string, powershell: string, plain: string, windows: string) => {
      if (failure) return match;
      const name = String(braced ?? powershell ?? plain ?? windows ?? "").trim();
      if (!name) {
        failure = "unresolved";
        return match;
      }
      const read = readVariable(name, options);
      if (!read.ok) {
        failure = read.reason;
        failureVariable = name;
        return match;
      }
      const nested = expandText(read.value, options, depth + 1);
      if (!nested.ok) {
        failure = nested.reason;
        failureVariable = nested.variable || name;
        return match;
      }
      variables.push(name);
      return nested.value;
    },
  );

  if (failure) {
    return failureVariable
      ? { ok: false, reason: failure, variable: failureVariable }
      : { ok: false, reason: failure };
  }

  let value = replaced;
  if (value.startsWith("~") && options.home) {
    const rest = value.slice(1);
    if (rest && rest[0] !== "/" && rest[0] !== "\\") {
      return { ok: false, reason: "unresolved" };
    }
    value = `${options.home}${rest}`;
  }
  if (/\$[0-9?@*#!$-]/.test(value)) return { ok: false, reason: "unresolved" };

  // Si tras sustituir quedan referencias, se intenta una pasada más; si no
  // cambian, la ruta no es resoluble de forma determinista.
  if (/\$\{?[A-Za-z_]|%[A-Za-z_][A-Za-z0-9_()]*%|\$env:/i.test(value)) {
    if (value === text) return { ok: false, reason: "unresolved" };
    return expandText(value, options, depth + 1);
  }

  return { ok: true, value, variables };
}

/**
 * Expande una ruta con variables de entorno conocidas. No resuelve `~user`,
 * listas de `PATH` ni sustituciones de comandos: esos casos se devuelven como
 * fallo para que el analizador los trate como dinámicos.
 */
export function expandEnvPath(value: string, options: EnvPathOptions = {}): EnvPathResult {
  const text = String(value || "").trim();
  if (!text) return { ok: false, reason: "unresolved" };
  if (!/[$%]/.test(text) && !text.startsWith("~")) {
    return { ok: true, value: text, variables: [] };
  }
  return expandText(text, options, 0);
}
