/*
 * Puerto de notificaciones del dominio.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El dominio no construye mensajes de Telegram. Solicita una vista semántica a
 * este puerto y el adaptador de canal activo decide cómo representarla.
 */
import type { OutboundMessage } from "../../contracts/channel";
import type { PendingPermission, RunReportStatus } from "../types";

export type CardContext = {
  project: string;
  branch: string;
  model: string;
  agent: string;
};

export type PermissionCardOptions = {
  alwaysSafe: boolean;
  canAnalyze: boolean;
  interactive: boolean;
  hasAdvisory?: boolean;
};

export type RunStartedModel = {
  context: CardContext;
  sessionID: string;
  title?: string;
  subagent?: boolean;
  metadataPending?: boolean;
  requestToken?: string;
  statusToken?: string;
};

export type RunCloseModel = {
  context: CardContext;
  sessionID: string;
  title?: string;
  durationMs: number;
  incidents: boolean;
  unknownSubagents: boolean;
  subagents: {
    total: number;
    succeeded: number;
    failed: number;
    interrupted: number;
    unknown: number;
  };
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalCost: number;
  };
  resultToken?: string;
  statusToken?: string;
  decisions?: {
    manualApproved: number;
    autoApproved: number;
    manualRejected: number;
  };
  report?: RunReportStatus;
};

export type RunTerminalModel = {
  context: CardContext;
  sessionID: string;
  kind: "error" | "interrupted";
  detail?: string;
  durationMs?: number;
  statusToken?: string;
  report?: RunReportStatus;
};

export type PermissionReportNoticeModel = {
  path: string;
  total: number;
  counts: {
    autoApproved: number;
    manualApproved: number;
    manualRejected: number;
    blocked: number;
    denied: number;
    failed: number;
    alreadySettled: number;
  };
};

/**
 * Contrato que implementa cada canal. Devuelve mensajes neutros; el canal
 * activo los codifica en su transporte.
 */
export interface NotificationPort {
  permissionCard(
    pending: PendingPermission,
    context: CardContext,
    options: PermissionCardOptions,
  ): OutboundMessage;
  permissionDetails(
    pending: PendingPermission,
    context: CardContext,
    options: { canAnalyze: boolean; hasAdvisory?: boolean; decided?: boolean },
  ): OutboundMessage;
  permissionCommand(
    pending: PendingPermission,
    index: number,
    context: CardContext,
    options?: { canAnalyze?: boolean },
  ): OutboundMessage | null;
  permissionLocal(
    pending: PendingPermission,
    index: number,
    context: CardContext,
  ): OutboundMessage | null;
  permissionLlm(
    pending: PendingPermission,
    index: number,
    context: CardContext,
  ): OutboundMessage | null;
  permissionDecision(
    pending: PendingPermission,
    decision: "once" | "always" | "reject",
    ok: boolean,
    context: CardContext,
    durationMs?: number,
    detailIDs?: readonly string[],
    options?: { canAnalyze?: boolean },
  ): OutboundMessage;
  autoApproved(
    pending: PendingPermission,
    context: CardContext,
    options: { canAnalyze: boolean; recordID?: string; detailID?: string },
  ): OutboundMessage;
  permissionKeyboard(
    token: string,
    alwaysSafe: boolean,
    hasAdvisory?: boolean,
    canAnalyze?: boolean,
  ): unknown;
  permissionInbox(
    pendings: readonly PendingPermission[],
    options: { interactive: boolean; project: string },
  ): OutboundMessage;
  runStarted(model: RunStartedModel): OutboundMessage;
  runClose(model: RunCloseModel): OutboundMessage;
  runTerminal(model: RunTerminalModel): OutboundMessage;
  permissionReportNotice(model: PermissionReportNoticeModel): OutboundMessage;
}
