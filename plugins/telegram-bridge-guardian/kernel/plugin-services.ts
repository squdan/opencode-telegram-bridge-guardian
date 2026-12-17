/*
 * Contrato del runtime compartido del plugin.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { SessionState } from "../opencode/types";
import type { ChannelPort } from "../contracts/channel";
import type { CommandBus } from "../contracts/commands";
import type { RuntimePort } from "../contracts/runtime";
import type { NotificationPort } from "../opencode/ports/notifications";
import type { PollingLock } from "../telegram/types";
import type { Logger } from "../shared/types";
import type { SessionWorkspaceGuard } from "../opencode/services/session-workspace.service";
import type { AuditLog } from "../opencode/services/audit.service";
import type { DecisionAuditLog } from "../opencode/services/decision-audit.service";
import type { PermissionReportService } from "../opencode/services/permission-report.service";
import type { createPermissionManager } from "../opencode/services/permission.service";
import type { createSessionTree } from "../opencode/services/session-tree.service";
import type { createFormatHelpers } from "./create-formatter";
import type { createDashboard } from "../telegram/services/dashboard.service";
import type { createEventSupport } from "../opencode/services/event-support.service";
import type { createRequestTracking } from "../opencode/services/request-tracking.service";
import type { createPollingController } from "../telegram/infrastructure/polling";
import type { createStreamController } from "../opencode/services/stream.service";
import type { createTelegramClient } from "../telegram/infrastructure/client";
import type { createPollingLock } from "../telegram/infrastructure/lock";
import type { FormInteractionService } from "../opencode/forms/form-interaction.service";
import type { LlmAnalysisService } from "../integrations/opencode-go/analysis.service";
import type { PermissionAutoApprovalService } from "../integrations/opencode-go/auto-approval.service";
import type { OpenCodeEventOrchestrator } from "../opencode/orchestrator";
import type { TelegramUpdateOrchestrator } from "../telegram/orchestrator";

type FormatterService = ReturnType<typeof createFormatHelpers>;
type DashboardService = ReturnType<typeof createDashboard>;
type EventSupportService = ReturnType<typeof createEventSupport>;
type RequestTrackingService = ReturnType<typeof createRequestTracking>;
type PollingController = ReturnType<typeof createPollingController>;
type StreamController = ReturnType<typeof createStreamController>;
type TelegramClient = ReturnType<typeof createTelegramClient>;
type PollingLockManager = ReturnType<typeof createPollingLock>;
type PermissionManagerService = ReturnType<typeof createPermissionManager>;
type SessionTreeService = ReturnType<typeof createSessionTree>;
import type {
  AgentDisplayNameRegistry,
  DecidedPermissionRegistry,
  ExpectedAgentChangeRegistry,
  FinalResultRegistry,
  FormTitleRegistry,
  InterruptNoticeRegistry,
  KnownSessionRegistry,
  PermissionCardRegistry,
  PermissionGroupTokenIndex,
  PermissionRequestTokenIndex,
  RunRegistry,
  SessionRegistry,
  StartRequestRegistry,
  ToolInputStreamBufferRegistry,
  ToolInputRegistry,
} from "../opencode/repositories/registries";

export type OpenCodeContext = {
  app?: { version?: string; channel?: string };
  location?: { project?: { directory?: string }; directory?: string };
  event: { subscribe: (options: { signal: AbortSignal }) => AsyncIterable<unknown> };
  session: {
    get: (input: any) => Promise<any>;
    list: (input: any) => Promise<any>;
    create: (input: any) => Promise<any>;
    prompt: (input: any) => Promise<any>;
    interrupt: (input: any) => Promise<any>;
    switchAgent: (input: any) => Promise<any>;
    hook: (name: string, handler: (input: any) => Promise<void>) => Promise<any>;
    wait: (input: any) => Promise<any>;
  };
  permission: {
    get: (input: any) => Promise<any>;
    list: (input: any) => Promise<any>;
    reply: (input: any) => Promise<any>;
  };
  storage: {
    get: (key: string) => Promise<any>;
    set: (key: string, value: any) => Promise<any>;
  };
  [key: string]: any;
};

export type PluginServices = {
  ctx: OpenCodeContext;
  logger: Logger;
  workspaceRoot: string;
  // Rutas adicionales de confianza para contención de permisos. No amplían el
  // aislamiento de sesiones ni autorizan operaciones por sí mismas.
  safeRoots: string[];
  // Rutas de binarios de confianza. No son rutas de datos.
  toolchainRoots: string[];
  projectName: string;
  initialGitBranch: string;
  currentGitBranch: string;
  pluginStartedAtMs: number;
  openCodeReleaseChannel: string;
  openCodeVersionLabel: string;

  sessionStatesByID: SessionRegistry;
  confirmedRootSessionIDs: Set<string>;
  runsByRootSessionID: RunRegistry;
  agentDisplayNameByAgentID: AgentDisplayNameRegistry;
  agentCatalogCache: {
    fetchedAt: number;
    items: Array<{ id: string; name: string; mode: string; hidden: boolean }>;
  } | null;
  expectedAgentChangesBySessionID: ExpectedAgentChangeRegistry;
  knownRootSessions: KnownSessionRegistry;
  pendingPermissionCardsByToken: PermissionCardRegistry;
  decidedPermissionSnapshotsByID: DecidedPermissionRegistry;
  finalResultsByToken: FinalResultRegistry;
  startedRequestsByToken: StartRequestRegistry;
  permissionCardTokenByRequest: PermissionRequestTokenIndex;
  permissionCardTokenByGroupKey: PermissionGroupTokenIndex;
  capturedToolInputsBySessionAndCall: ToolInputRegistry;
  streamingToolInputBuffersBySessionAndCall: ToolInputStreamBufferRegistry;
  pendingFormTitleBySessionID: FormTitleRegistry;
  unroutedFormTitlesByFormID: FormTitleRegistry;
  interruptNoticeSuppressionUntilBySessionID: InterruptNoticeRegistry;
  inProcessPollingOwnerKeys: Set<string>;
  processedOpenCodeEventIDs: Set<string>;
  processedOpenCodeEventOrder: string[];

  activeSessionID: string;
  isShuttingDown: boolean;
  isTelegramReady: boolean;
  telegramBootstrapFailedPermanently: boolean;
  isSessionIdleHookRegistered: boolean;
  isEventStreamRegistered: boolean;
  eventStreamConnectionCount: number;
  isReconcilingPermissions: boolean;
  lastProcessedTelegramUpdateID: number;
  lastTelegramErrorNoticeAt: number;
  telegramPollingState:
    | "desactivado"
    | "inactivo"
    | "iniciando"
    | "activo"
    | "conflicto"
    | "en espera de otra instancia"
    | "sin offset seguro";
  hasPollingStarted: boolean;
  hasNotifiedPollingConflict: boolean;
  webhookManagementStatus: string;
  ownedPollingLock: PollingLock | null;
  abortController: AbortController;

  // Helpers de presentación y estado de la instancia.
  formatter: FormatterService;
  dashboard: DashboardService;
  getOrCreateSessionState: (sessionID: string) => SessionState;
  getActiveSessionID: () => string;
  branchForDirectory: (directory: string) => string;
  displayAgent: (value: string) => string;
  versionLabel: () => string;
  /** Versión del propio plugin (VERSION/package.json), no la de OpenCode. */
  pluginVersionLabel?: () => string;
  /** Huella del código instalado para detectar copias desactualizadas. */
  pluginFingerprint?: () => string;
  header: (
    title: string,
    sessionID?: string,
    overrides?: { model?: string; agent?: string; usage?: boolean },
  ) => string;
  usageFooter: (session: SessionState) => string;

  // Componentes creados por las factories.
  channel: ChannelPort;
  runtime: RuntimePort;
  commandBus: CommandBus;
  notifications: NotificationPort;
  telegramClient: TelegramClient;
  pollingLockManager: PollingLockManager;
  sessionTree: SessionTreeService;
  permissionManager: PermissionManagerService;
  openCodeEvents: OpenCodeEventOrchestrator;
  telegramUpdates: TelegramUpdateOrchestrator;
  eventSupport: EventSupportService;
  formInteractions: FormInteractionService;
  requestTracking: RequestTrackingService;
  llmAnalysis: LlmAnalysisService;
  autoApproval: PermissionAutoApprovalService;
  pollingController: PollingController;
  streamController: StreamController;
  sessionWorkspace: SessionWorkspaceGuard;
  auditLog: AuditLog;
  decisionAudit: DecisionAuditLog;
  permissionReport: PermissionReportService;
};

/**
 * Subconjunto de servicios que necesita un comando de Telegram.
 */
export type TelegramCommandServices = Pick<
  PluginServices,
  | "activeSessionID"
  | "autoApproval"
  | "confirmedRootSessionIDs"
  | "ctx"
  | "dashboard"
  | "eventSupport"
  | "expectedAgentChangesBySessionID"
  | "formInteractions"
  | "formatter"
  | "getActiveSessionID"
  | "getOrCreateSessionState"
  | "interruptNoticeSuppressionUntilBySessionID"
  | "isEventStreamRegistered"
  | "isSessionIdleHookRegistered"
  | "isTelegramReady"
  | "knownRootSessions"
  | "logger"
  | "ownedPollingLock"
  | "pendingFormTitleBySessionID"
  | "pendingPermissionCardsByToken"
  | "permissionManager"
  | "projectName"
  | "runsByRootSessionID"
  | "sessionStatesByID"
  | "sessionTree"
  | "sessionWorkspace"
  | "telegramClient"
  | "telegramPollingState"
  | "unroutedFormTitlesByFormID"
  | "webhookManagementStatus"
  | "workspaceRoot"
  | "auditLog"
>;

/**
 * Subconjunto de servicios que necesita un handler de evento de OpenCode.
 */
export type OpenCodeEventServices = Pick<
  PluginServices,
  | "activeSessionID"
  | "autoApproval"
  | "branchForDirectory"
  | "capturedToolInputsBySessionAndCall"
  | "channel"
  | "confirmedRootSessionIDs"
  | "ctx"
  | "currentGitBranch"
  | "dashboard"
  | "displayAgent"
  | "eventSupport"
  | "expectedAgentChangesBySessionID"
  | "formatter"
  | "formInteractions"
  | "getActiveSessionID"
  | "getOrCreateSessionState"
  | "interruptNoticeSuppressionUntilBySessionID"
  | "isShuttingDown"
  | "abortController"
  | "knownRootSessions"
  | "logger"
  | "notifications"
  | "pendingFormTitleBySessionID"
  | "pendingPermissionCardsByToken"
  | "permissionCardTokenByRequest"
  | "permissionManager"
  | "projectName"
  | "runsByRootSessionID"
  | "sessionStatesByID"
  | "sessionTree"
  | "sessionWorkspace"
  | "requestTracking"
  | "auditLog"
  | "decisionAudit"
  | "permissionReport"
  | "streamingToolInputBuffersBySessionAndCall"
  | "telegramClient"
  | "unroutedFormTitlesByFormID"
>;

/** Servicios necesarios para listar y registrar sesiones recientes. */
export type SessionCatalogServices = Pick<
  PluginServices,
  "confirmedRootSessionIDs" | "ctx" | "formatter" | "knownRootSessions" | "workspaceRoot"
>;
