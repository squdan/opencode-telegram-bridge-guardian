/*
 * Semántica de rutas para el análisis de comandos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Mantiene separadas tres nociones que antes se mezclaban:
 *  - rutas de datos (workspace + safeRoots),
 *  - rutas de toolchain (binarios de confianza, no acceso a datos),
 *  - destinos de red (URLs), que no son rutas de archivo.
 */
import * as fs from "node:fs";
import {
  POSIX_PATH_SEMANTICS,
  type PathSemantics,
} from "./semantics";
import { platformFamily } from "./platform";
import { isUserDirectoryValue } from "./profile";

const SECRET_PATH_PATTERNS: RegExp[] = [
  /(^|[\\/])\.env(?:\.[^\\/]*)?($|[\\/])/i,
  /(^|[\\/])telegram\.env($|[\\/])/i,
  /(^|[\\/])\.envrc($|[\\/])/i,
  /(^|[\\/])\.ssh([\\/]|$)/i,
  /(^|[\\/])\.aws([\\/]|$)/i,
  /(^|[\\/])\.azure([\\/]|$)/i,
  /(^|[\\/])\.gnupg([\\/]|$)/i,
  /(^|[\\/])\.kube[\\/]config($|[\\/])/i,
  /(^|[\\/])\.docker[\\/]config\.json($|[\\/])/i,
  /(^|[\\/])\.config[\\/](?:gcloud|gh|opencode)([\\/]|$)/i,
  /(^|[\\/])Library[\\/](?:Keychains|Application Support[\\/](?:Google[\\/]Chrome|Firefox))([\\/]|$)/i,
  /(^|[\\/])AppData[\\/](?:Roaming|Local)[\\/](?:Microsoft[\\/](?:Credentials|Vault|Crypto)|Google[\\/]Chrome)([\\/]|$)/i,
  /(^|[\\/])Windows[\\/]System32[\\/]config[\\/](?:SAM|SECURITY|SYSTEM|SOFTWARE)$/i,
  /(^|[\\/])data[\\/](?:misc[\\/]keystore([\\/]|$)|system[\\/]users[\\/]\d+[\\/]accounts\.db$)/i,
  /(^|[\\/])\.(?:pgpass|my\.cnf|mylogin\.cnf|mongorc\.js)$/i,
  /(^|[\\/])\.terraform([\\/]|$)/i,
  /(^|[\\/])\.git[\\/]config$/i,
  /(^|[\\/])\.npmrc($|[\\/])/i,
  /(^|[\\/])\.yarnrc(?:\.yml)?($|[\\/])/i,
  /(^|[\\/])\.pypirc($|[\\/])/i,
  /(^|[\\/])\.netrc($|[\\/])/i,
  /(^|[\\/])\.git-credentials($|[\\/])/i,
  /(^|[\\/])terraform\.tfstate(?:\.backup)?($|[\\/])/i,
  /(^|[\\/])credentials?(?:\.[^\\/]*)?($|[\\/])/i,
  /(^|[\\/])secrets?([\\/._-]|$)/i,
  /(^|[\\/])(?:id_rsa|id_dsa|id_ed25519|id_ecdsa)(?:\.[^\\/]*)?$/i,
  /\.(?:pem|key|pfx|p12|jks|keystore|kdbx)$/i,
  /(^|[\\/])appsettings\.[^\\/]*\.json($|[\\/])/i,
  /(^|[\\/])web\.config($|[\\/])/i,
  /(^|[\\/])[^\\/]*(?:password|passwd|secret|credential)[^\\/]*\.(?:txt|json|ya?ml|env|ini|cfg|conf|properties|xml)$/i,
  /(^|[\\/])etc[\\/](?:passwd|shadow|gshadow|sudoers)($|[\\/])/i,
];

const SAFE_EXAMPLE_FILES = /(^|[\\/])\.env\.(?:example|sample|template|dist|defaults)($|[\\/])/i;

/** Sumideros estándar que no escriben datos persistentes. */
export function isNullDevicePath(
  value: string,
  platform = "win32",
): boolean {
  const normalized = String(value || "")
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .toLowerCase();
  const family = platformFamily(platform);
  const windows =
    family === "windows" || family === "msys" || family === "cygwin";
  return (
    normalized === "/dev/null" ||
    normalized === "$null" ||
    normalized === "/dev/stdout" ||
    normalized === "/dev/stderr" ||
    (windows && normalized === "nul") ||
    (windows && normalized === String.raw`\\.\nul`) ||
    (windows && /^(?:con|prn|aux|com[1-9]|lpt[1-9])$/.test(normalized)) ||
    (windows &&
      /^[\\/]{2}[.?][\\/](?:con|prn|aux|com[1-9]|lpt[1-9]|nul)$/.test(
        normalized,
      ))
  );
}

export function isSecretPath(value: string): boolean {
  if (SAFE_EXAMPLE_FILES.test(value)) return false;
  return SECRET_PATH_PATTERNS.some((pattern) => pattern.test(value));
}

/**
 * `~`, `$HOME`, `%USERPROFILE%`, `%APPDATA%`, `$XDG_CONFIG_HOME` y `%TEMP%`
 * apuntan a directorios del usuario, fuera del workspace.
 */
export function isHomePath(value: string): boolean {
  const trimmed = stripQuotes(value);
  return (
    trimmed === "~" ||
    /^~[\\/]/.test(trimmed) ||
    /^~[A-Za-z0-9._-]+(?:[\\/]|$)/.test(trimmed) ||
    isUserDirectoryValue(trimmed)
  );
}

export function stripQuotes(value: string): string {
  return String(value || "")
    .trim()
    .replace(/^['"]|['"]$/g, "");
}

function canUseHostRealpath(semantics: PathSemantics): boolean {
  if (semantics.id === "posix") return process.platform !== "win32";
  if (semantics.id === "win32") return process.platform === "win32";
  // WSL/Cygwin/MSYS declaran equivalencias. En un host POSIX su forma nativa
  // es la que el host puede resolver, así que sí se aplica `realpath`; en un
  // host Windows se mantiene la resolución léxica para no confundir `/c/...`
  // con una ruta del disco actual.
  if (
    semantics.id === "wsl" ||
    semantics.id === "cygwin" ||
    semantics.id === "msys"
  ) {
    return process.platform !== "win32";
  }
  return false;
}

function hostCanSee(semantics: PathSemantics): boolean {
  return canUseHostRealpath(semantics);
}

function aliasesOf(value: string, semantics: PathSemantics): string[] {
  const values = semantics.aliases(value).map((item) => stripQuotes(item)).filter(Boolean);
  const native = values.filter((item) => {
    if (semantics.isAbsolute(item) || semantics.isRooted(item) || isHomePath(item)) return true;
    // Una forma `C:\...` o UNC solo es nativa en win32; en WSL/Cygwin/MSYS se
    // usa la equivalencia POSIX y se descarta la forma ajena.
    return !/^[A-Za-z]:[\\/]/.test(item) && !/^\\\\/.test(item);
  });
  return [...new Set(native.length ? native : values)];
}

export type ContainmentCache = {
  entries: Map<string, { at: number; exists: boolean; resolved: string }>;
};

const CONTAINMENT_CACHE_TTL_MS = 2000;

export function createContainmentCache(): ContainmentCache {
  return { entries: new Map() };
}

function cachedRootInfo(
  value: string,
  semantics: PathSemantics,
  cache?: ContainmentCache,
): { exists: boolean; resolved: string } {
  const key = `${semantics.id}\u0000${value}`;
  if (cache) {
    const hit = cache.entries.get(key);
    if (hit && Date.now() - hit.at < CONTAINMENT_CACHE_TTL_MS) return hit;
  }
  const exists = hostCanSee(semantics) ? fs.existsSync(value) : true;
  const resolved = realpathOrSelf(value, semantics);
  const info = { at: Date.now(), exists, resolved };
  cache?.entries.set(key, info);
  return info;
}

function realpathOrSelf(value: string, semantics: PathSemantics): string {
  if (!canUseHostRealpath(semantics)) return semantics.resolve(value);
  try {
    return fs.realpathSync(value);
  } catch {
    return semantics.resolve(value);
  }
}

/**
 * Resuelve el objetivo sin ampliar una ruta relativa fuera del workspace.
 * Para una ruta relativa inexistente se conserva la resolución léxica; para una
 * existente (o un ancestro existente, p. ej. un symlink) se usa `realpath` para
 * detectar escapes. En plataformas distintas del anfitrión solo se aplica la
 * resolución léxica: es fail-closed y no inventa symlinks.
 */
function resolveTargetPath(value: string, root: string, semantics: PathSemantics): string {
  const absolute = semantics.isAbsolute(value);
  const lexical = absolute ? semantics.resolve(value) : semantics.resolve(root, value);
  if (!canUseHostRealpath(semantics)) return lexical;
  let current = lexical;
  const suffix: string[] = [];

  while (!fs.existsSync(current)) {
    const parent = semantics.dirname(current);
    if (parent === current) return lexical;
    suffix.unshift(semantics.basename(current));
    current = parent;
    // Una ruta relativa no puede ampliarse por encima del workspace: si el
    // ancestro ya está fuera, la resolución léxica es la correcta.
    if (!absolute && !isInsideRoot(current, root, semantics) && current !== semantics.resolve(root)) {
      return lexical;
    }
  }

  try {
    return semantics.join(fs.realpathSync(current), ...suffix);
  } catch {
    return lexical;
  }
}

function isInsideRoot(target: string, root: string, semantics: PathSemantics): boolean {
  const relative = semantics.relative(root, target);
  return (
    relative === "" ||
    (!relative.startsWith(`..${semantics.sep}`) && relative !== ".." && !semantics.isAbsolute(relative))
  );
}

type ContainmentOptions = {
  workspaceRoot: string;
  safeRoots?: readonly string[];
  toolchainRoots?: readonly string[];
  /** Caché opcional por análisis para no repetir realpath de las raíces. */
  cache?: ContainmentCache;
};

export type Containment = {
  insideWorkspace: boolean;
  insideSafeRoot: boolean;
  insideToolchainRoot: boolean;
  outside: boolean;
};

/**
 * Calcula la contención de una ruta frente a workspace, rutas seguras y
 * toolchains. Las toolchains no amplían el workspace: solo autorizan la
 * búsqueda de ejecutables, no la lectura o escritura de datos.
 */
export function containmentOf(
  value: string,
  options: ContainmentOptions,
  semantics: PathSemantics = POSIX_PATH_SEMANTICS,
): Containment {
  const trimmed = stripQuotes(value);
  if (!trimmed) {
    return {
      insideWorkspace: false,
      insideSafeRoot: false,
      insideToolchainRoot: false,
      outside: false,
    };
  }
  if (isHomePath(trimmed)) {
    return {
      insideWorkspace: false,
      insideSafeRoot: false,
      insideToolchainRoot: false,
      outside: true,
    };
  }
  if (trimmed === ".." || trimmed.startsWith("../") || trimmed.startsWith("..\\")) {
    return {
      insideWorkspace: false,
      insideSafeRoot: false,
      insideToolchainRoot: false,
      outside: true,
    };
  }

  const rootCandidates = aliasesOf(options.workspaceRoot || ".", semantics).map(
    (item) => cachedRootInfo(item, semantics, options.cache).resolved,
  );
  const targetCandidates = aliasesOf(trimmed, semantics).map((item) =>
    resolveTargetPath(item, rootCandidates[0] || ".", semantics),
  );

  if (targetCandidates.some((target) => rootCandidates.some((root) => isInsideRoot(target, root, semantics)))) {
    return {
      insideWorkspace: true,
      insideSafeRoot: true,
      insideToolchainRoot: false,
      outside: false,
    };
  }

  // Una raíz segura/toolchain inexistente no se amplía a su padre ni se da por
  // buena: si aparece después, el operador debe declararla de nuevo. En una
  // plataforma extranjera no se consulta el FS del anfitrión: la contención es
  // léxica y fail-closed.
  const matchesRoot = (candidate: string) => {
    const info = cachedRootInfo(candidate, semantics, options.cache);
    if (hostCanSee(semantics) && !info.exists) return false;
    if (semantics.rootOf(info.resolved) === info.resolved) return false;
    return targetCandidates.some((target) =>
      isInsideRoot(target, info.resolved, semantics),
    );
  };

  const safe = (options.safeRoots || []).some(matchesRoot);

  const toolchain = (options.toolchainRoots || []).some(matchesRoot);

  return {
    insideWorkspace: false,
    insideSafeRoot: safe,
    insideToolchainRoot: toolchain,
    // Una toolchain de confianza no es una ruta de datos, pero sí está fuera
    // del workspace. El llamador decide qué capacidad emitir.
    outside: !safe,
  };
}

export function isOutsideWorkspacePath(
  value: string,
  workspaceRoot: string,
  safeRoots: readonly string[] = [],
  semantics: PathSemantics = POSIX_PATH_SEMANTICS,
): boolean {
  return containmentOf(value, { workspaceRoot, safeRoots }, semantics).outside;
}

export function isInsideWorkspace(
  value: string,
  workspaceRoot: string,
  safeRoots: readonly string[] = [],
  semantics: PathSemantics = POSIX_PATH_SEMANTICS,
): boolean {
  const trimmed = stripQuotes(value);
  if (!trimmed || isHomePath(trimmed)) return false;
  return !isOutsideWorkspacePath(trimmed, workspaceRoot, safeRoots, semantics);
}

export function isDynamicValue(value: string, dialect?: string): boolean {
  const text = String(value || "");
  if (/[$`]/.test(text) || text.includes("$(") || text.includes("${")) return true;
  if (/%[A-Za-z_][A-Za-z0-9_]*%/.test(text) || /![A-Za-z_][A-Za-z0-9_]*!/.test(text)) return true;
  if (/\$env:|@\(|@\{/.test(text)) return true;
  if (dialect === "fish" && /(?<![$\\])\([^)]*\)/.test(text)) return true;
  return false;
}

/**
 * Expansiones que no pueden introducir una ruta, un comando ni un secreto:
 * códigos de salida, PID, contadores y variables numéricas del shell. Se usan
 * para no degradar a `unknown` constructos habituales como `echo "check:$?"`.
 */
const BENIGN_EXPANSIONS = new Set([
  "?",
  "#",
  "$",
  "!",
  "-",
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "@",
  "*",
  "RANDOM",
  "SECONDS",
  "LINENO",
  "PIPESTATUS",
  "BASHPID",
  "PPID",
  "UID",
  "EUID",
  "SHLVL",
  "BASH_SUBSHELL",
  "HOME",
  "PWD",
  "OLDPWD",
  "TMPDIR",
]);

export function isBenignExpansion(value: string): boolean {
  const text = String(value || "");
  if (!text.includes("$")) return true;
  // Una sustitución de comandos siempre se analiza aparte; nunca es benigna.
  if (text.includes("`") || /\$\((?!\()/.test(text)) return false;
  const matches = text.matchAll(/\$\{([^}]*)\}|\$([A-Za-z_][A-Za-z0-9_]*|[0-9?@*#!$-])/g);
  for (const match of matches) {
    const expression = String(match[1] ?? match[2] ?? "").trim();
    const raw = expression.replace(/^[!#]/, "");
    const name = /^[0-9?@*#!$-]$/.test(raw) ? raw : raw.split(/[:+\-?=]/)[0] ?? "";
    if (!BENIGN_EXPANSIONS.has(name)) return false;
  }
  return true;
}

/** Quita un sufijo/prefijo `$PATH` de una entrada de PATH sin ocultar el resto. */
export function stripPathExpansion(value: string): string {
  let text = String(value || "");
  let previous = "";
  while (text !== previous) {
    previous = text;
    text = text
      .replace(/:?\$\{?PATH\}?(:|$)/gi, (_match, tail: string) => (tail === ":" ? ":" : ""))
      .replace(/;?%PATH%(;|$)/gi, (_match, tail: string) => (tail === ";" ? ";" : ""))
      .replace(/;?\$env:PATH(;|$)/gi, (_match, tail: string) => (tail === ";" ? ";" : ""));
    text = text.replace(/^[:;]+|[:;]+$/g, "");
  }
  return text;
}

export function isWildcardValue(value: string): boolean {
  return /[*?[\]{}]/.test(value);
}

export function isExplicitPathToken(token: string): boolean {
  const value = stripQuotes(token);
  return (
    value.startsWith("./") ||
    value.startsWith("../") ||
    value.startsWith("/") ||
    value.startsWith("\\") ||
    value.startsWith("~") ||
    /^[A-Za-z]:/.test(value) ||
    /^\\\\/.test(value) ||
    /[\\/]/.test(value)
  );
}
