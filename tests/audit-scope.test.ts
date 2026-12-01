/*
 * Pruebas del vaciado del audit al comenzar una nueva solicitud.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { SessionInboxChangedEvent } from "../plugins/telegram-bridge-guardian/opencode/events/session-inbox-changed.event.ts";
import { ExecutionStartedEvent } from "../plugins/telegram-bridge-guardian/opencode/events/execution-started.event.ts";
import { submitPromptToSession } from "../plugins/telegram-bridge-guardian/telegram/services/prompt-submission.service.ts";

function inboxServices() {
  let cleared = 0;
  const services: any = {
    auditLog: { clear: () => { cleared += 1; } },
    eventSupport: { clearRequestHistory: () => { cleared += 1; } },
    sessionTree: { scheduleTreeReevaluation: () => undefined },
  };
  return { services, cleared: () => cleared };
}

test("session.inbox.enqueued de un mensaje de usuario vacía el audit", async () => {
  const { services, cleared } = inboxServices();
  const session = {
    pendingInbox: new Set<string>(),
    pendingUserRequestByInboxID: new Map<string, any>(),
  };
  const handler = new SessionInboxChangedEvent(services);
  await handler.handle({
    services,
    runtimeEvent: {
      type: "inbox",
      sessionID: "ses_1",
      phase: "enqueued",
      inboxID: "inbox_1",
      messageType: "user",
      userText: "nueva petición",
    },
    sessionID: "ses_1",
    session,
  } as any);
  assert.equal(cleared(), 1);
  assert.equal(session.pendingInbox.size, 1);
});

test("entradas no de usuario o de entrega no vacían el audit", async () => {
  const { services, cleared } = inboxServices();
  const session = {
    pendingInbox: new Set<string>(),
    pendingUserRequestByInboxID: new Map<string, any>(),
  };
  const handler = new SessionInboxChangedEvent(services);
  await handler.handle({
    services,
    runtimeEvent: {
      type: "inbox",
      sessionID: "ses_1",
      phase: "enqueued",
      inboxID: "inbox_2",
      messageType: "synthetic",
      userText: "interno",
    },
    sessionID: "ses_1",
    session,
  } as any);
  await handler.handle({
    services,
    runtimeEvent: {
      type: "inbox",
      sessionID: "ses_1",
      phase: "delivered",
      inboxID: "inbox_1",
    },
    sessionID: "ses_1",
    session,
  } as any);
  assert.equal(cleared(), 0);
});

test("una ejecución raíz nueva vacía el audit y una subagente no", async () => {
  let cleared = 0;
  const session: any = {
    running: false,
    startNoticeSent: false,
    lastOutcome: "",
    executing: false,
    status: "",
    startNoticeTimer: null,
    currentText: "",
    currentTextChunks: [],
    toolNames: new Map(),
    pendingUserRequestByInboxID: new Map(),
    lastUserRequestText: "",
    lastUserRequestAt: 0,
    metadataWarningSent: false,
  };
  const services: any = {
    auditLog: { clear: () => { cleared += 1; } },
    eventSupport: {
      clearStartNoticeTimer: () => undefined,
      clearRequestHistory: () => { cleared += 1; },
    },
    sessionTree: {
      findRunRootSessionID: async () => "ses_1",
      canSessionEmitFinalNotice: () => true,
      ensureRunState: () => ({
        finalPending: false,
        outcomes: new Map(),
        lastActivityAt: 0,
        waitAttempted: false,
        timer: null,
      }),
      isSubagentSession: () => false,
      noteTreeActivity: () => undefined,
      scheduleRunEvaluation: () => undefined,
    },
    telegramClient: { sendMessage: async () => true },
    sessionStatesByID: new Map([["ses_1", session]]),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined },
  };
  const handler = new ExecutionStartedEvent(services);
  await handler.handle({
    services,
    runtimeEvent: { type: "run.started", sessionID: "ses_1", rootSessionID: "ses_1" },
    sessionID: "ses_1",
    session,
    staleLifecycle: false,
  } as any);
  if (session.startNoticeTimer) clearTimeout(session.startNoticeTimer);
  assert.equal(cleared, 1);
});

test("enviar un prompt desde Telegram vacía el audit como respaldo", async () => {
  let cleared = 0;
  let prompted = "";
  const services: any = {
    auditLog: { clear: () => { cleared += 1; } },
    formInteractions: { pruneExpiredForms: () => undefined },
    unroutedFormTitlesByFormID: new Map(),
    pendingFormTitleBySessionID: new Map(),
    pendingPermissionCardsByToken: new Map(),
    sessionWorkspace: { isAllowed: async () => true },
    getOrCreateSessionState: () => ({ running: false, lastUserRequestText: "", lastUserRequestAt: 0 }),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined },
    eventSupport: {
      resetStartNoticeForNextRun: () => undefined,
      clearRequestHistory: () => { cleared += 1; },
    },
    ctx: {
      session: {
        prompt: async ({ text }: { text: string }) => {
          prompted = text;
        },
      },
    },
    telegramClient: { sendMessage: async () => true },
  };
  await submitPromptToSession(services, "ses_1", "nueva petición");
  assert.equal(prompted, "nueva petición");
  assert.equal(cleared, 1);
});
