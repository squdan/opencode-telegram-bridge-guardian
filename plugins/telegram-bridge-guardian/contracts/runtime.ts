/*
 * Contrato común de runtime de agente.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * OpenCode, Claude Code u otro runtime traducen sus eventos y APIs a este
 * contrato. El dominio solo consume eventos normalizados y operaciones
 * semánticas.
 */

export type RuntimeID = string;

export type RuntimeCapabilities = {
  sessions: boolean;
  prompts: boolean;
  interrupt: boolean;
  agents: boolean;
  permissions: boolean;
  forms: boolean;
  usage: boolean;
  storage: boolean;
  eventStream: boolean;
};

export type SessionSummary = {
  sessionID: string;
  title: string;
  directory?: string;
  parentID?: string;
  forkOf?: string;
  subpath?: string;
  model?: string;
  agent?: string;
  busyAt?: number;
  idleAt?: number;
  outcome?: string;
  running?: boolean;
  status?: string;
  lastActivityAt?: number;
};

export type SessionInfo = SessionSummary & {
  subpath?: string;
  agent?: string;
  model?: string;
};

export type PermissionRequest = {
  requestID: string;
  sessionID: string;
  action: string;
  resources: string[];
  command?: string;
  patterns?: string[];
  summary: string;
  createdAt: number;
  sourceMessageID?: string;
  permission?: string;
  tool?: string;
  type?: string;
  pattern?: string;
  cwd?: string;
  workdir?: string;
  source?: { id?: string; messageID?: string };
  metadata?: Record<string, unknown>;
  input?: Record<string, unknown>;
  save?: unknown;
  title?: string;
  description?: string;
  message?: string;
};

export type PermissionReply = {
  sessionID: string;
  requestID: string;
  decision: "once" | "always" | "reject";
};

export type PermissionReplyResult = {
  ok: boolean;
  requestID: string;
  error?: string;
};

export type FormFieldOption = {
  value: string;
  label: string;
  description?: string;
};

export type FormField = {
  key: string;
  title?: string;
  type: "string" | "number" | "integer" | "boolean" | "multiselect" | "external" | "unknown";
  required?: boolean;
  options?: FormFieldOption[];
  custom?: boolean;
};

export type FormRequest = {
  formID: string;
  sessionID: string;
  title: string;
  fields: FormField[];
  metadata?: Record<string, unknown>;
};

export type RuntimeEventBody =
  | {
      type: "run.started";
      sessionID: string;
      rootSessionID: string;
      requestText?: string;
      agent?: string;
      model?: string;
    }
  | {
      type: "run.finished";
      sessionID: string;
      outcome: "succeeded" | "failed" | "interrupted";
      text?: string;
      reason?: string;
    }
  | { type: "step"; sessionID: string; phase: "started" | "finished" | "failed"; name?: string; model?: string; agent?: string; error?: string }
  | { type: "text"; sessionID: string; phase: "started" | "delta" | "ended"; text?: string }
  | {
      type: "tool";
      sessionID: string;
      phase: "called" | "input" | "succeeded" | "failed";
      name?: string;
      callID?: string;
      input?: unknown;
      inputPhase?: "started" | "delta" | "ended";
      inputDelta?: string;
      inputText?: string;
      error?: string;
    }
  | { type: "permission.requested"; request: PermissionRequest }
  | { type: "permission.resolved"; requestID: string; sessionID?: string }
  | { type: "form.requested"; form: FormRequest }
  | { type: "form.resolved"; formID: string; sessionID?: string; outcome: "replied" | "cancelled" | "rejected" }
  | {
      type: "session.updated";
      change: "created" | "viewed" | "renamed" | "moved" | "forked";
      session: SessionSummary;
      subpath?: string;
    }
  | { type: "session.deleted"; sessionID: string }
  | { type: "activity"; sessionID: string; status?: string; idle?: boolean }
  | { type: "vcs.changed"; sessionID?: string; branch?: string; directory?: string }
  | { type: "usage.updated"; sessionID: string; inputTokens?: number; outputTokens?: number; cost?: number }
  | { type: "agent.changed"; sessionID: string; from?: string; to: string }
  | { type: "model.changed"; sessionID: string; model: string; previous?: string }
  | {
      type: "shell";
      sessionID: string;
      phase: "started" | "ended";
      command?: string;
      shellID?: string;
      cwd?: string;
      exitCode?: number;
      signal?: string;
      status?: string;
    }
  | {
      type: "inbox";
      sessionID: string;
      phase: "enqueued" | "delivered" | "cancelled";
      text?: string;
      inboxID?: string;
      messageType?: string;
      userText?: string;
    }
  | { type: "retry"; sessionID: string; delayMs?: number; attempt?: number; error?: string }
  | { type: "compaction"; sessionID: string; phase: "started" | "ended" | "failed"; error?: string }
  | { type: "unknown"; rawType: string; payload: unknown };

export type RuntimeEvent = RuntimeEventBody & {
  /** Marca temporal del evento nativo, si el runtime la aporta. */
  createdAt?: number;
};

export type RuntimeEventHandler = (event: RuntimeEvent) => Promise<void>;

export type StoragePort = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
};

export type FormPort = {
  submit(formID: string, values: Record<string, string>): Promise<boolean>;
};

export interface RuntimePort {
  readonly id: RuntimeID;
  readonly capabilities: RuntimeCapabilities;
  start(handler?: RuntimeEventHandler): Promise<void>;
  stop(): Promise<void>;
  /** Entrega un evento nativo del runtime; el adaptador lo normaliza. */
  ingest?(event: unknown): Promise<void>;
  listSessions(): Promise<SessionSummary[]>;
  getSession(sessionID: string): Promise<SessionInfo | null>;
  createSession(input?: { title?: string }): Promise<SessionInfo>;
  prompt(sessionID: string, text: string): Promise<void>;
  interrupt(sessionID: string): Promise<void>;
  switchAgent(sessionID: string, agent: string): Promise<void>;
  listPermissions(sessionIDs: readonly string[]): Promise<PermissionRequest[]>;
  replyPermission(replies: readonly PermissionReply[]): Promise<PermissionReplyResult[]>;
  storage?: StoragePort;
  forms?: FormPort;
}
