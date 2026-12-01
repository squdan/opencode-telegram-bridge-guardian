/*
 * Runtime falso completo para pruebas de contrato.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type {
  PermissionReply,
  PermissionReplyResult,
  PermissionRequest,
  RuntimeCapabilities,
  RuntimeEvent,
  RuntimeEventHandler,
  RuntimePort,
  SessionInfo,
  SessionSummary,
} from "../../plugins/telegram-bridge-guardian/contracts/runtime.ts";

export class FakeRuntime implements RuntimePort {
  readonly id = "fake";
  readonly capabilities: RuntimeCapabilities = {
    sessions: true,
    prompts: true,
    interrupt: true,
    agents: true,
    permissions: true,
    forms: true,
    usage: true,
    storage: true,
    eventStream: true,
  };
  readonly calls: Array<{ method: string; args?: unknown }> = [];
  readonly events: RuntimeEvent[] = [];
  private handler: RuntimeEventHandler | undefined;
  private sessions = new Map<string, SessionInfo>();
  private permissions: PermissionRequest[] = [];
  readonly storage = {
    get: async (key: string) => {
      this.calls.push({ method: "storage.get", args: key });
      return `value:${key}`;
    },
    set: async (key: string, value: unknown) => {
      this.calls.push({ method: "storage.set", args: { key, value } });
    },
  };
  readonly forms = {
    submit: async (formID: string, values: Record<string, string>) => {
      this.calls.push({ method: "forms.submit", args: { formID, values } });
      return true;
    },
  };

  async start(handler?: RuntimeEventHandler): Promise<void> {
    this.handler = handler;
  }

  async stop(): Promise<void> {
    this.handler = undefined;
  }

  async ingest(event: unknown): Promise<void> {
    this.calls.push({ method: "ingest", args: event });
    const data = event as RuntimeEvent;
    if (data && typeof data === "object" && "type" in data) {
      await this.handler?.(data);
    }
  }

  async listSessions(): Promise<SessionSummary[]> {
    this.calls.push({ method: "listSessions" });
    return [...this.sessions.values()];
  }

  async getSession(sessionID: string): Promise<SessionInfo | null> {
    this.calls.push({ method: "getSession", args: sessionID });
    return this.sessions.get(sessionID) ?? null;
  }

  async createSession(input: { title?: string } = {}): Promise<SessionInfo> {
    this.calls.push({ method: "createSession", args: input });
    const session = { sessionID: `s${this.sessions.size + 1}`, title: input.title || "Nueva" };
    this.sessions.set(session.sessionID, session);
    return session;
  }

  async prompt(sessionID: string, text: string): Promise<void> {
    this.calls.push({ method: "prompt", args: { sessionID, text } });
  }

  async interrupt(sessionID: string): Promise<void> {
    this.calls.push({ method: "interrupt", args: sessionID });
  }

  async switchAgent(sessionID: string, agent: string): Promise<void> {
    this.calls.push({ method: "switchAgent", args: { sessionID, agent } });
  }

  async listPermissions(sessionIDs: readonly string[]): Promise<PermissionRequest[]> {
    this.calls.push({ method: "listPermissions", args: sessionIDs });
    return this.permissions.filter((request) => sessionIDs.includes(request.sessionID));
  }

  async replyPermission(replies: readonly PermissionReply[]): Promise<PermissionReplyResult[]> {
    this.calls.push({ method: "replyPermission", args: replies });
    return replies.map((reply) => ({ ok: true, requestID: reply.requestID }));
  }

  seedSession(session: SessionInfo): void {
    this.sessions.set(session.sessionID, session);
  }

  seedPermission(request: PermissionRequest): void {
    this.permissions.push(request);
  }

  emitForTest(event: RuntimeEvent): Promise<void> {
    this.events.push(event);
    return this.handler?.(event) ?? Promise.resolve();
  }
}
