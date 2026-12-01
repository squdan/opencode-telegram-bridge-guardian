/*
 * Registros tipados para el estado mutable de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Extienden Map para conservar compatibilidad con el código existente, pero
 * añaden métodos de dominio y documentan la intención de cada colección.
 */
import type {
  DecidedPermissionSnapshot,
  PendingPermission,
  RunState,
  SessionState,
  StoredFinalResult,
  StoredStartRequest,
} from "../types";

export class SessionRegistry extends Map<string, SessionState> {
  getOrCreate(sessionID: string, factory: () => SessionState): SessionState {
    const existing = this.get(sessionID);
    if (existing) return existing;
    const created = factory();
    this.set(sessionID, created);
    return created;
  }
}

export class RunRegistry extends Map<string, RunState> {}

export class KnownSessionRegistry extends Map<
  string,
  { sessionID: string; title: string; createdAt?: string }
> {}

export class ExpectedAgentChangeRegistry extends Map<
  string,
  {
    agent: string;
    expiresAt: number;
    confirmed: boolean;
    commandResponded: boolean;
    notified: boolean;
  }
> {}

export class PermissionCardRegistry extends Map<string, PendingPermission> {}

export class DecidedPermissionRegistry extends Map<string, DecidedPermissionSnapshot> {}

export class FinalResultRegistry extends Map<string, StoredFinalResult> {}

export class StartRequestRegistry extends Map<string, StoredStartRequest> {}

export class PermissionRequestTokenIndex extends Map<string, string> {}

export class PermissionGroupTokenIndex extends Map<string, string> {}

export class ToolInputRegistry extends Map<
  string,
  { name: string; input: Record<string, string>; updatedAt: number }
> {}

export class ToolInputStreamBufferRegistry extends Map<
  string,
  { name: string; raw: string; updatedAt: number }
> {}

export class FormTitleRegistry extends Map<string, string> {}

export class AgentDisplayNameRegistry extends Map<string, string> {}

export class InterruptNoticeRegistry extends Map<string, number> {}
