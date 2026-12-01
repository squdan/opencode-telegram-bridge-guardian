/*
 * Logger común con prefijo, contexto, redacción y registro opcional en fichero.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Además del mensaje, se redactan los argumentos. Así un `Error` de red o un
 * objeto de payload no puede volcar tokens o cabeceras a los logs.
 *
 * El registro en fichero se activa con `GUARDIAN_LOG_DIR` y se configura al
 * arrancar con el workspace efectivo, igual que el informe de permisos. Antes
 * de esa configuración solo se escribe por consola para no crear ficheros en
 * un directorio equivocado.
 *
 * Cada solicitud escribe en su propio fichero. El contexto viaja con
 * `AsyncLocalStorage` para que promesas, timers y servicios anidados no
 * reutilicen el fichero de otra solicitud de la misma sesión.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { redactSecrets } from "./redaction";
import { safeJson } from "./json";
import { CONFIG } from "./config";
import { normalizeConfiguredPath } from "./safe-paths";
import type { Logger } from "./types";

const MAX_LOGGED_ARG_CHARS = 8000;
const LOG_FILE_PREFIX = "telegram-bridge";
const LOG_FILE_SEGMENT_MAX_CHARS = 96;

const LEVEL_ORDER: Record<"debug" | "info" | "warn" | "error", number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export type LogContext = {
  /** Sesión que originó la entrada. */
  sessionID?: string;
  /** Solicitud/run concreto dentro de la sesión. */
  requestID?: string;
};

const logContextStorage = new AsyncLocalStorage<LogContext>();

let baseDirectory = "";
let fileLoggingConfigured = false;
let fileLoggingDisabled = false;
let fileErrorReported = false;
let currentDirectory = "";
let requestSequence = 0;

function isEnabled(level: "debug" | "info" | "warn" | "error"): boolean {
  return LEVEL_ORDER[level] >= LEVEL_ORDER[CONFIG.LOG_LEVEL];
}

function describeError(error: Error, depth = 0): string {
  const parts = [`${error.name}: ${error.message}`];
  if (typeof error.stack === "string" && error.stack.trim()) parts.push(error.stack);
  try {
    const own: Record<string, unknown> = {};
    for (const key of Object.keys(error)) {
      if (key === "cause") continue;
      own[key] = (error as unknown as Record<string, unknown>)[key];
    }
    if (Object.keys(own).length > 0) parts.push(`detalles: ${safeJson(own)}`);
  } catch {
    // Las propiedades del error son diagnóstico opcional; el stack sigue siendo
    // útil aunque no se puedan enumerar.
  }
  const cause = (error as Error & { cause?: unknown }).cause;
  if (cause !== undefined && depth < 2) {
    parts.push(
      `causa: ${
        cause instanceof Error ? describeError(cause, depth + 1) : redactSecrets(String(cause))
      }`,
    );
  }
  return parts.join("\n");
}

function redactLogArg(value: unknown): string {
  let text: string;
  if (typeof value === "string") {
    text = value;
  } else if (value instanceof Error) {
    text = describeError(value);
  } else if (value === null || typeof value !== "object") {
    text = String(value);
  } else {
    text = safeJson(value);
  }
  const redacted = redactSecrets(text);
  return redacted.length > MAX_LOGGED_ARG_CHARS
    ? `${redacted.slice(0, MAX_LOGGED_ARG_CHARS)}… [truncado]`
    : redacted;
}

function configuredDirectory(): string {
  const configured = String(CONFIG.LOG_DIR || "").trim();
  if (!configured) return "";
  const normalized = normalizeConfiguredPath(configured);
  if (normalized.error) return "";
  return path.isAbsolute(normalized.value)
    ? path.resolve(normalized.value)
    : path.resolve(baseDirectory || process.cwd(), normalized.value);
}

function safeFileSegment(value: string | undefined): string {
  const cleaned = String(value || "")
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "");
  return cleaned.slice(0, LOG_FILE_SEGMENT_MAX_CHARS);
}

function filePathFor(context: LogContext | undefined = logContextStorage.getStore()): string {
  const directory = configuredDirectory();
  if (!directory) return "";
  const session = safeFileSegment(context?.sessionID);
  const request = safeFileSegment(context?.requestID);
  const suffix = session && request ? `${session}-${request}` : session || request || "system";
  return path.join(directory, `${LOG_FILE_PREFIX}-${suffix}.log`);
}

function writeToFile(
  level: "debug" | "info" | "warn" | "error",
  line: string,
  args: readonly string[],
): void {
  if (!fileLoggingConfigured || fileLoggingDisabled) return;
  const file = filePathFor();
  if (!file) return;
  const directory = path.dirname(file);
  try {
    if (directory !== currentDirectory) {
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      currentDirectory = directory;
    }
    const argText = args.length ? ` ${args.join(" ")}` : "";
    const entry = `${new Date().toISOString()} ${level.toUpperCase()} ${line}${argText}\n`;
    fs.appendFileSync(file, entry, { encoding: "utf8", mode: 0o600 });
  } catch (error) {
    if (fileErrorReported) return;
    fileErrorReported = true;
    fileLoggingDisabled = true;
    // No se usa el logger para evitar una recursión si el fallo es del propio
    // sistema de ficheros.
    const detail = error instanceof Error ? error.stack || error.message : String(error);
    console.error(
      `[telegram-notify] No se pudo escribir el registro de aplicación en ${file}; se continúa solo por consola:`,
      redactSecrets(detail),
    );
  }
}

/**
 * Activa el registro en fichero y fija la base para rutas relativas. Debe
 * llamarse una sola vez al arrancar, cuando ya se conoce el workspace.
 */
export function configureFileLogging(workspaceRoot = ""): void {
  baseDirectory = workspaceRoot ? path.resolve(workspaceRoot) : "";
  fileLoggingConfigured = true;
  fileLoggingDisabled = false;
  fileErrorReported = false;
  // Se deja vacío para que la primera escritura cree el directorio.
  currentDirectory = "";
}

/** Directorio efectivo del registro, o "" cuando está desactivado. */
export function applicationLogDirectory(): string {
  return configuredDirectory();
}

/**
 * Ruta del fichero para un contexto concreto. Sin contexto devuelve el fichero
 * del sistema, que recoge arranque, polling y errores sin sesión identificable.
 */
export function applicationLogFilePath(context?: LogContext): string {
  return filePathFor(context);
}

/** Ejecuta una operación con el contexto de log indicado. */
export function runWithLogContext<T>(context: LogContext, fn: () => T): T {
  return logContextStorage.run(context, fn);
}

/** Contexto activo, útil para diagnóstico y tests. */
export function currentLogContext(): LogContext | undefined {
  return logContextStorage.getStore();
}

/**
 * Identificador estable y legible para una solicitud. El nombre del fichero
 * añade la sesión, así que basta con que sea único dentro del proceso.
 */
export function createLogRequestID(now = Date.now()): string {
  requestSequence = (requestSequence + 1) % 1_000_000;
  return `${now.toString(36)}-${requestSequence.toString(36)}`;
}

/** Solo para tests: vuelve al estado inicial sin registro en fichero. */
export function resetFileLoggingForTests(): void {
  baseDirectory = "";
  fileLoggingConfigured = false;
  fileLoggingDisabled = false;
  fileErrorReported = false;
  currentDirectory = "";
  requestSequence = 0;
  logContextStorage.disable();
}

export function createLogger(namespace = "telegram-notify"): Logger {
  const prefix = `[${namespace}]`;
  const write = (method: "debug" | "info" | "warn" | "error", message: string, args: unknown[]) => {
    if (!isEnabled(method)) return;
    const text = redactSecrets(String(message));
    // Algunos módulos históricos ya incluyen el prefijo en el propio mensaje.
    const line = text.startsWith(prefix) ? text : `${prefix} ${text}`;
    const redactedArgs = args.map(redactLogArg);
    console[method](line, ...redactedArgs);
    writeToFile(method, line, redactedArgs);
  };
  return {
    debug: (message, ...args) => write("debug", message, args),
    info: (message, ...args) => write("info", message, args),
    warn: (message, ...args) => write("warn", message, args),
    error: (message, ...args) => write("error", message, args),
  };
}
