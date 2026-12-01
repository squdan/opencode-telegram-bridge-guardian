/*
 * Contrato único de callback_data.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Telegram limita callback_data a 64 bytes. Centralizar prefijos, parseo y
 * validación evita que cada handler invente su propio formato y que un botón
 * quede silenciosamente inservible.
 */
import type { PermissionDecision } from "../../opencode/types";
import type { Locale } from "../../shared/i18n/index";
import {
  CALLBACK_DATA_MAX_BYTES,
  callbackData,
  fitsCallbackData,
} from "../../shared/callback-data";

export { CALLBACK_DATA_MAX_BYTES, fitsCallbackData };

export type TelegramAction =
  | { kind: "permission"; token: string; decision: PermissionDecision }
  | { kind: "permission-details"; token: string }
  | { kind: "permission-command"; token: string; index: number }
  | { kind: "permission-local"; token: string; index: number }
  | { kind: "permission-llm"; token: string; index: number }
  | { kind: "analyze"; token: string }
  | { kind: "result"; token: string }
  | { kind: "request"; token: string }
  | { kind: "run-status"; token: string }
  | { kind: "session"; sessionID: string }
  | { kind: "session-interrupt"; sessionID: string; confirm: boolean }
  | { kind: "dashboard"; command: "refresh" | "pending" | "details" | "auto"; sessionID?: string }
  | { kind: "mode"; target: "plan" | "build" }
  | { kind: "audit-session"; sessionID: string }
  | { kind: "audit-page"; sessionID: string; offset: number }
  | { kind: "audit-detail"; id: string }
  | { kind: "auto-approval-detail"; id: string }
  | { kind: "language"; locale: Locale }
  | { kind: "language-connection"; locale: Locale }
  | { kind: "form"; raw: string }
  | { kind: "llm"; raw: string }
  | { kind: "auto-approval"; raw: string }
  | { kind: "unknown"; raw: string };

function tokenData(prefix: string, token: string): string {
  return callbackData(prefix, token);
}

function indexedTokenData(prefix: string, token: string, index: number): string {
  return callbackData(prefix, token, Math.max(0, Math.floor(index)));
}

export const actionData = {
  permission: (token: string, decision: PermissionDecision): string =>
    tokenData(`perm:${token}`, decision),
  permissionDetails: (token: string): string => tokenData("permdetail", token),
  permissionCommand: (token: string, index: number): string =>
    indexedTokenData("permcmd", token, index),
  permissionLocal: (token: string, index: number): string =>
    indexedTokenData("permlocal", token, index),
  permissionLlm: (token: string, index: number): string =>
    indexedTokenData("permllm", token, index),
  analyze: (token: string): string => tokenData("analyze", token),
  result: (token: string): string => tokenData("result", token),
  request: (token: string): string => tokenData("request", token),
  runStatus: (token: string): string => tokenData("runstatus", token),
  session: (sessionID: string): string => tokenData("sess", sessionID),
  dashboardRefresh: (): string => "dash:refresh",
  dashboardPending: (): string => "dash:pending",
  dashboardDetails: (sessionID?: string): string => {
    if (!sessionID) return "dash:details";
    const data = `dash:details:${sessionID}`;
    return fitsCallbackData(data) ? data : "dash:details";
  },
  dashboardAuto: (sessionID?: string): string => {
    if (!sessionID) return "dash:auto";
    const data = `dash:auto:${sessionID}`;
    return fitsCallbackData(data) ? data : "dash:auto";
  },
  mode: (target: "plan" | "build"): string => `mode:${target}`,
  auditSession: (sessionID: string): string => callbackData("audit", sessionID),
  auditPage: (sessionID: string, offset: number): string =>
    callbackData("auditp", sessionID, Math.max(0, Math.floor(offset))),
  auditDetail: (id: string): string => tokenData("auditd", id),
  autoApprovalDetail: (id: string): string => tokenData("aad", id),
  language: (locale: Locale): string => `lang:${locale}`,
  languageConnection: (locale: Locale): string => `langconn:${locale}`,
  sessionInterrupt: (sessionID: string, confirm = false): string => {
    const data = `${confirm ? "sessintok" : "sessint"}:${sessionID}`;
    return fitsCallbackData(data) ? data : "";
  },
};

const TOKEN_16 = /^[a-f0-9]{16}$/;

export function parseTelegramAction(raw: string): TelegramAction {
  const data = String(raw || "");
  if (data === "dash:refresh") return { kind: "dashboard", command: "refresh" };
  if (data === "dash:pending") return { kind: "dashboard", command: "pending" };
  if (data === "dash:details") return { kind: "dashboard", command: "details" };
  if (data === "dash:auto") return { kind: "dashboard", command: "auto" };

  const mode = data.match(/^mode:(plan|build)$/);
  if (mode) return { kind: "mode", target: mode[1]! as "plan" | "build" };

  const auditPage = data.match(/^auditp:(.+):(\d+)$/);
  if (auditPage) {
    return {
      kind: "audit-page",
      sessionID: auditPage[1]!,
      offset: Number(auditPage[2]!),
    };
  }

  const auditEntryDetail = data.match(/^auditd:([a-f0-9]{16})$/);
  if (auditEntryDetail && TOKEN_16.test(auditEntryDetail[1]!)) {
    return { kind: "audit-detail", id: auditEntryDetail[1]! };
  }

  const auditSession = data.match(/^audit:(.+)$/);
  if (auditSession) return { kind: "audit-session", sessionID: auditSession[1]! };

  const connectionLanguage = data.match(/^langconn:(es|en)$/);
  if (connectionLanguage) {
    return { kind: "language-connection", locale: connectionLanguage[1]! as Locale };
  }

  const language = data.match(/^lang:(es|en)$/);
  if (language) {
    return { kind: "language", locale: language[1]! as Locale };
  }

  const perm = data.match(/^perm:([a-f0-9]{16}):(once|always|reject)$/);
  if (perm && TOKEN_16.test(perm[1]!)) {
    return {
      kind: "permission",
      token: perm[1]!,
      decision: perm[2]! as PermissionDecision,
    };
  }

  const detail = data.match(/^permdetail:([a-f0-9]{16})$/);
  if (detail && TOKEN_16.test(detail[1]!)) {
    return { kind: "permission-details", token: detail[1]! };
  }

  const command = data.match(/^permcmd:([a-f0-9]{16}):(\d+)$/);
  if (command && TOKEN_16.test(command[1]!)) {
    return { kind: "permission-command", token: command[1]!, index: Number(command[2]!) };
  }

  const local = data.match(/^permlocal:([a-f0-9]{16}):(\d+)$/);
  if (local && TOKEN_16.test(local[1]!)) {
    return { kind: "permission-local", token: local[1]!, index: Number(local[2]!) };
  }

  const llm = data.match(/^permllm:([a-f0-9]{16}):(\d+)$/);
  if (llm && TOKEN_16.test(llm[1]!)) {
    return { kind: "permission-llm", token: llm[1]!, index: Number(llm[2]!) };
  }

  const analyze = data.match(/^analyze:([a-f0-9]{16})$/);
  if (analyze && TOKEN_16.test(analyze[1]!)) {
    return { kind: "analyze", token: analyze[1]! };
  }

  const result = data.match(/^result:([a-f0-9]{16})$/);
  if (result && TOKEN_16.test(result[1]!)) {
    return { kind: "result", token: result[1]! };
  }

  const request = data.match(/^request:([a-f0-9]{16})$/);
  if (request && TOKEN_16.test(request[1]!)) {
    return { kind: "request", token: request[1]! };
  }

  const runStatus = data.match(/^runstatus:([a-f0-9]{16})$/);
  if (runStatus && TOKEN_16.test(runStatus[1]!)) {
    return { kind: "run-status", token: runStatus[1]! };
  }

  const session = data.match(/^sess:(.+)$/);
  if (session) {
    return { kind: "session", sessionID: session[1]! };
  }

  const dashDetails = data.match(/^dash:details:(.+)$/);
  if (dashDetails) {
    return { kind: "dashboard", command: "details", sessionID: dashDetails[1]! };
  }

  const dashAuto = data.match(/^dash:auto:(.+)$/);
  if (dashAuto) {
    return { kind: "dashboard", command: "auto", sessionID: dashAuto[1]! };
  }

  const auditDetail = data.match(/^aad:([a-f0-9]{16})$/);
  if (auditDetail && TOKEN_16.test(auditDetail[1]!)) {
    return { kind: "auto-approval-detail", id: auditDetail[1]! };
  }

  const interrupt = data.match(/^(sessint|sessintok):(.+)$/);
  if (interrupt) {
    return {
      kind: "session-interrupt",
      sessionID: interrupt[2]!,
      confirm: interrupt[1]! === "sessintok",
    };
  }

  if (data.startsWith("form:")) return { kind: "form", raw: data };
  if (data.startsWith("llm:")) return { kind: "llm", raw: data };
  if (data.startsWith("aa:")) return { kind: "auto-approval", raw: data };

  return { kind: "unknown", raw: data };
}
