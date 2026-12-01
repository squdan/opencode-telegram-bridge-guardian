/*
 * Cliente HTTP local para los formularios de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El contexto del plugin servidor no expone ctx.session.form, pero el servidor
 * publica los endpoints /api/session/:id/form. Se descubre la URL y la contraseña
 * desde el registro local del servicio.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { t } from "../../shared/i18n/index";
import { createLogger } from "../../shared/logger";
import { firstString } from "../../shared/text";
import type { FormAnswerValue, FormInfo } from "./types";

const logger = createLogger();

type ServiceEndpoint = { url: string; password: string };

export type PreviousTurnMessage = {
  requestText: string;
  resultText: string;
  agentName: string;
  completedAt: number;
};

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function messageTimestamp(entry: any, key: "completed" | "created" = "completed"): number {
  const raw =
    (key === "completed" ? entry?.time?.completed : entry?.time?.created) ??
    entry?.time?.created ??
    entry?.createdAt ??
    entry?.created_at;
  if (raw === undefined || raw === null || raw === "") return 0;
  const value = Number(raw);
  if (!Number.isFinite(value)) return 0;
  return value < 1e12 ? value * 1000 : value;
}

function assistantText(entry: any): string {
  const content = Array.isArray(entry?.content) ? entry.content : [];
  return content
    .filter((part: any) => part?.type === "text" && typeof part.text === "string")
    .map((part: any) => part.text)
    .join("\n\n")
    .trim();
}

function isLoopbackEndpoint(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return LOOPBACK_HOSTS.has(host) || /^127(?:\.\d{1,3}){3}$/.test(host);
  } catch {
    return false;
  }
}

export class LocalOpenCodeFormError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 0, code = "FORM_ERROR") {
    super(message);
    this.name = "LocalOpenCodeFormError";
    this.status = status;
    this.code = code;
  }
}

const SERVICE_FILE_CANDIDATES = () => {
  const stateHome = (process.env.XDG_STATE_HOME || "").trim();
  const home = os.homedir();
  const localAppData = (process.env.LOCALAPPDATA || "").trim();
  const appData = (process.env.APPDATA || "").trim();
  const programData = (process.env.ProgramData || "").trim();
  return [
    stateHome ? path.join(stateHome, "opencode", "service.json") : "",
    path.join(home, ".local", "state", "opencode", "service.json"),
    path.join(home, ".config", "opencode", "service.json"),
    localAppData ? path.join(localAppData, "opencode", "service.json") : "",
    appData ? path.join(appData, "opencode", "service.json") : "",
    programData ? path.join(programData, "opencode", "service.json") : "",
  ].filter(Boolean);
};

function isProcessAlive(pid: unknown): boolean {
  // Los registros antiguos pueden no incluir pid; se aceptan. Un pid presente
  // pero inválido no se considera vivo.
  if (pid === undefined || pid === null) return true;
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Lee el registro del servicio local con comprobaciones de seguridad. Un
 * fichero enlazado, de otro usuario o escribible por terceros no debe poder
 * redirigir la contraseña Basic a otro servicio loopback.
 */
function readServiceFile(file: string): any | null {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    if (process.platform !== "win32") {
      const uid = typeof process.getuid === "function" ? process.getuid() : null;
      if (uid !== null && stat.uid !== uid) {
        logger.warn(`El registro ${file} pertenece a otro usuario; se ignora.`);
        return null;
      }
      if (stat.mode & 0o022) {
        logger.warn(
          `El registro ${file} es escribible por grupo/otros; se ignora.`,
        );
        return null;
      }
      if (stat.mode & 0o077) {
        logger.warn(
          `El registro ${file} es legible por grupo/otros; se recomienda chmod 600.`,
        );
      }
    }
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function readServiceEndpoint(): ServiceEndpoint | null {
  const envUrl = (process.env.OPENCODE_SERVER_URL || "").trim();
  const envPassword = (process.env.OPENCODE_SERVER_PASSWORD || "").trim();
  if (envUrl && envPassword) {
    if (isLoopbackEndpoint(envUrl)) return { url: envUrl, password: envPassword };
    logger.warn(
      `OPENCODE_SERVER_URL no apunta a loopback (${envUrl}); se ignora para no enviar la contraseña fuera del equipo.`,
    );
  }

  for (const file of SERVICE_FILE_CANDIDATES()) {
    try {
      if (!fs.existsSync(file)) continue;
      const parsed = readServiceFile(file);
      if (
        typeof parsed?.url === "string" &&
        typeof parsed?.password === "string" &&
        parsed.url &&
        parsed.password &&
        isProcessAlive(parsed.pid)
      ) {
        if (!isLoopbackEndpoint(parsed.url)) {
          logger.warn(
            `El registro ${file} apunta a un host no loopback (${parsed.url}); se ignora para proteger la contraseña local.`,
          );
          continue;
        }
        return { url: parsed.url, password: parsed.password };
      }
    } catch {
      // Se ignora un registro ilegible y se prueba el siguiente.
    }
  }

  return null;
}

function basicAuth(password: string): string {
  return `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
}

export class LocalOpenCodeFormClient {
  private cached: ServiceEndpoint | null = null;
  private cachedAt = 0;

  isAvailable(): boolean {
    return Boolean(this.endpoint());
  }

  async listForms(sessionID: string): Promise<FormInfo[]> {
    const result = await this.request("GET", `/api/session/${encodeURIComponent(sessionID)}/form`);
    const entries = Array.isArray(result?.data) ? result.data : [];
    return entries.map((entry: any) => this.normalizeForm(entry)).filter(Boolean) as FormInfo[];
  }

  async replyForm(
    sessionID: string,
    formID: string,
    answer: Record<string, FormAnswerValue>,
  ): Promise<void> {
    await this.request(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/form/${encodeURIComponent(formID)}/reply`,
      { answer },
    );
  }

  async cancelForm(sessionID: string, formID: string): Promise<void> {
    await this.request(
      "DELETE",
      `/api/session/${encodeURIComponent(sessionID)}/form/${encodeURIComponent(formID)}`,
    );
  }

  /**
   * Recupera el texto del último mensaje de usuario. Se usa como fallback si
   * el evento session.inbox.enqueued no llegó antes del aviso de inicio.
   * `notBefore` permite descartar mensajes anteriores a la ejecución actual.
   */
  async latestUserMessageText(sessionID: string, notBefore = 0): Promise<string> {
    const entries = await this.listMessages(sessionID, "user", 1);
    const entry = entries[0];
    if (!entry || typeof entry !== "object") return "";
    const createdAt = messageTimestamp(entry, "created");
    if (notBefore > 0 && createdAt > 0 && createdAt < notBefore) return "";
    return firstString(entry.text, entry.payload?.text);
  }

  /**
   * Recupera el último turno cerrado antes de `beforeTimestamp`: el texto final
   * del asistente y el mensaje de usuario inmediatamente anterior. Se usa para
   * que el análisis entienda continuaciones como «aplica los cambios propuestos»
   * después de un plan. No inventa texto si la API no lo devuelve.
   */
  async previousTurn(
    sessionID: string,
    beforeTimestamp: number,
  ): Promise<PreviousTurnMessage | null> {
    if (!sessionID || !(beforeTimestamp > 0)) return null;

    const assistants = await this.listMessages(sessionID, "assistant", 20);
    for (const entry of assistants) {
      const completedAt = messageTimestamp(entry, "completed");
      if (!completedAt || completedAt >= beforeTimestamp) continue;
      const resultText = assistantText(entry);
      if (!resultText) continue;

      let requestText = "";
      const users = await this.listMessages(sessionID, "user", 20);
      for (const userEntry of users) {
        const createdAt = messageTimestamp(userEntry, "created");
        if (!createdAt || createdAt >= completedAt) continue;
        requestText = firstString(userEntry.text, userEntry.payload?.text);
        if (requestText) break;
      }

      return {
        requestText,
        resultText,
        agentName: firstString(entry.agent),
        completedAt,
      };
    }
    return null;
  }

  private async listMessages(
    sessionID: string,
    type: "user" | "assistant",
    limit: number,
  ): Promise<any[]> {
    const result = await this.request(
      "GET",
      `/api/session/${encodeURIComponent(sessionID)}/message?type=${type}&order=desc&limit=${limit}`,
    );
    return Array.isArray(result?.data) ? result.data : [];
  }

  private normalizeForm(entry: any): FormInfo | null {
    const form = entry?.form ?? entry;
    if (!form || typeof form !== "object") return null;
    const id = String(form.id || "").trim();
    const sessionID = String(form.sessionID || form.sessionId || "").trim();
    if (!id || !sessionID) return null;
    return {
      id,
      sessionID,
      title: String(form.title || "Formulario de OpenCode"),
      metadata: form.metadata,
      fields: Array.isArray(form.fields) ? form.fields : [],
    };
  }

  private endpoint(): ServiceEndpoint | null {
    const now = Date.now();
    if (this.cached && now - this.cachedAt < 10000) return this.cached;
    this.cached = readServiceEndpoint();
    this.cachedAt = now;
    return this.cached;
  }

  private async request(method: string, route: string, body?: unknown): Promise<any> {
    const endpoint = this.endpoint();
    if (!endpoint) {
      throw new LocalOpenCodeFormError(
        t("form.service_not_found"),
        0,
        "NO_SERVICE",
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(`${endpoint.url.replace(/\/+$/, "")}${route}`, {
        method,
        headers: {
          Authorization: basicAuth(endpoint.password),
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await response.text();
      let parsed: any = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          // Un error HTML o texto plano se resume por el código HTTP.
          parsed = null;
        }
      }
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          // La contraseña del registro puede haber cambiado; forzar relectura.
          this.cached = null;
          this.cachedAt = 0;
        }
        const message = parsed?.message || parsed?.error || `HTTP ${response.status}`;
        throw new LocalOpenCodeFormError(
          String(message),
          response.status,
          `HTTP_${response.status}`,
        );
      }
      return parsed;
    } catch (error) {
      if (error instanceof LocalOpenCodeFormError) throw error;
      if ((error as any)?.name === "AbortError") {
        throw new LocalOpenCodeFormError("Timeout al llamar a OpenCode", 0, "TIMEOUT");
      }
      throw new LocalOpenCodeFormError(String(error), 0, "NETWORK_ERROR");
    } finally {
      clearTimeout(timeout);
    }
  }
}

export function describeFormError(error: unknown): string {
  if (error instanceof LocalOpenCodeFormError) {
    if (error.code === "NO_SERVICE") return t("form.service_not_found");
    if (error.status === 404) return t("form.not_found");
    if (error.status === 409) return t("form.already_answered");
    if (error.code === "TIMEOUT") return t("form.service_timeout");
    return error.message;
  }
  return String(error);
}
