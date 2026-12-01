/*
 * Runtime OpenCode: implementación del contrato de runtime.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El ciclo de vida y el stream de eventos siguen en `OpenCodeAdapter`. Este
 * adaptador expone las operaciones semánticas que el dominio necesita y deja
 * el contrato listo para otro runtime.
 */
import { t } from "../../shared/i18n/index";
import type {
  FormPort,
  PermissionReply,
  PermissionReplyResult,
  PermissionRequest,
  RuntimeCapabilities,
  RuntimeEventHandler,
  RuntimePort,
  SessionInfo,
  SessionSummary,
  StoragePort,
} from "../../contracts/runtime";
import type { PluginServices } from "../../kernel/plugin-services";
import { toItems } from "./pagination";
import { runtimeCapabilities } from "../../kernel/adapter-registry";
import { asObject, firstNumber, firstString } from "../../shared/text";
import { agentLabel, modelLabel } from "../labels";
import { extractSessionID } from "../payload";
import { normalizeOpenCodeEvent } from "./event-normalizer";

function toSummary(entry: any): SessionSummary | null {
  const sessionID = firstString(entry?.id, entry?.sessionID);
  if (!sessionID) return null;
  return {
    sessionID,
    title: firstString(entry?.title, entry?.slug, sessionID),
    directory: firstString(entry?.location?.directory, entry?.directory) || undefined,
    parentID: firstString(entry?.parentID) || undefined,
    running: typeof entry?.running === "boolean" ? entry.running : undefined,
    status: firstString(entry?.status) || undefined,
    lastActivityAt: firstNumber(entry?.time?.updated, entry?.updatedAt) ?? undefined,
  };
}

function toPermissionRequest(entry: any): PermissionRequest | null {
  const requestID = firstString(entry?.id, entry?.requestID);
  const sessionID = firstString(entry?.sessionID, entry?.session?.id);
  if (!requestID || !sessionID) return null;
  const action = firstString(entry?.action, entry?.type, "permiso");
  const resources = Array.isArray(entry?.resources)
    ? entry.resources.filter((item: unknown): item is string => typeof item === "string")
    : [];
  return {
    requestID,
    sessionID,
    action,
    resources,
    command: firstString(entry?.command, entry?.input?.command) || undefined,
    patterns: Array.isArray(entry?.patterns)
      ? entry.patterns.filter((item: unknown): item is string => typeof item === "string")
      : undefined,
    summary: firstString(entry?.summary, entry?.message, action),
    createdAt: firstNumber(entry?.createdAt, entry?.time) ?? Date.now(),
    sourceMessageID: firstString(entry?.source?.messageID) || undefined,
  };
}

export class OpenCodeRuntime implements RuntimePort {
  readonly id = "opencode";
  readonly capabilities: RuntimeCapabilities;
  private eventHandler: RuntimeEventHandler | undefined;
  readonly storage: StoragePort | undefined;
  readonly forms: FormPort | undefined;
  private readonly services: PluginServices;

  constructor(services: PluginServices) {
    this.services = services;
    this.capabilities = runtimeCapabilities("opencode");
    const ctx = services.ctx;
    this.storage =
      typeof ctx?.storage?.get === "function" && typeof ctx?.storage?.set === "function"
        ? {
            get: (key) => ctx.storage.get(key),
            set: (key, value) => ctx.storage.set(key, value),
          }
        : undefined;
    this.forms = undefined;
  }

  async start(handler?: RuntimeEventHandler): Promise<void> {
    // El stream de eventos lo inicia OpenCodeAdapter. El handler queda
    // registrado para el día en que otro runtime lo necesite.
    this.eventHandler = handler;
  }

  async stop(): Promise<void> {
    this.eventHandler = undefined;
  }

  async ingest(event: unknown): Promise<void> {
    const raw = asObject(event);
    const rawType = firstString(raw?.type);
    if (!rawType) return;
    const data = asObject(raw?.data ?? raw?.properties ?? raw?.payload ?? {});
    const sessionID = extractSessionID(raw, data);
    const normalized = normalizeOpenCodeEvent(rawType, data, sessionID);
    await this.eventHandler?.(normalized);
  }

  eventHandlerOrUndefined(): RuntimeEventHandler | undefined {
    return this.eventHandler;
  }

  async listSessions(): Promise<SessionSummary[]> {
    const ctx = this.services.ctx;
    if (typeof ctx?.session?.list !== "function") return [];
    const page: any = await ctx.session.list({
      directory: this.services.workspaceRoot,
      limit: 50,
      order: "desc",
      archived: false,
    });
    const entries = toItems(page);
    return entries.map(toSummary).filter((item: SessionSummary | null): item is SessionSummary => !!item);
  }

  async getSession(sessionID: string): Promise<SessionInfo | null> {
    const ctx = this.services.ctx;
    if (typeof ctx?.session?.get !== "function") return null;
    const info = asObject(await ctx.session.get({ sessionID }));
    const summary = toSummary(info);
    if (!summary) return null;
    return {
      ...summary,
      subpath: firstString(info?.subpath) || undefined,
      agent: agentLabel(info?.agent) || firstString(info?.agentName) || undefined,
      model: modelLabel(info?.model) || firstString(info?.modelName) || undefined,
    };
  }

  async createSession(input: { title?: string } = {}): Promise<SessionInfo> {
    const ctx = this.services.ctx;
    if (typeof ctx?.session?.create !== "function") {
      throw new Error(t("runtime.session_create_unavailable"));
    }
    const created = asObject(
      await ctx.session.create({ ...(input.title ? { title: input.title } : {}) }),
    );
    const summary = toSummary(created);
    if (!summary) throw new Error(t("runtime.invalid_session"));
    return summary;
  }

  async prompt(sessionID: string, text: string): Promise<void> {
    const ctx = this.services.ctx;
    if (typeof ctx?.session?.prompt !== "function") {
      throw new Error(t("runtime.session_prompt_unavailable"));
    }
    await ctx.session.prompt({ sessionID, parts: [{ type: "text", text }] });
  }

  async interrupt(sessionID: string): Promise<void> {
    const ctx = this.services.ctx;
    if (typeof ctx?.session?.interrupt !== "function") {
      throw new Error(t("runtime.session_interrupt_unavailable"));
    }
    await ctx.session.interrupt({ sessionID, resume: false });
  }

  async switchAgent(sessionID: string, agent: string): Promise<void> {
    const ctx = this.services.ctx;
    if (typeof ctx?.session?.switchAgent !== "function") {
      throw new Error(t("runtime.session_switch_unavailable"));
    }
    await ctx.session.switchAgent({ sessionID, agent });
  }

  async listPermissions(sessionIDs: readonly string[]): Promise<PermissionRequest[]> {
    const ctx = this.services.ctx;
    if (typeof ctx?.permission?.list !== "function") return [];
    const result: any = await ctx.permission.list({
      ...(sessionIDs.length === 1 ? { sessionID: sessionIDs[0] } : {}),
    });
    const entries = toItems(result);
    return entries
      .map(toPermissionRequest)
      .filter((item: PermissionRequest | null): item is PermissionRequest => !!item);
  }

  async replyPermission(replies: readonly PermissionReply[]): Promise<PermissionReplyResult[]> {
    const ctx = this.services.ctx;
    const results: PermissionReplyResult[] = [];
    for (const reply of replies) {
      if (typeof ctx?.permission?.reply !== "function") {
        results.push({ ok: false, requestID: reply.requestID, error: "permission.reply no disponible" });
        continue;
      }
      try {
        await ctx.permission.reply({
          sessionID: reply.sessionID,
          requestID: reply.requestID,
          decision: reply.decision,
        });
        results.push({ ok: true, requestID: reply.requestID });
      } catch (error) {
        results.push({
          ok: false,
          requestID: reply.requestID,
          error: String((error as { message?: string })?.message || error),
        });
      }
    }
    return results;
  }
}
