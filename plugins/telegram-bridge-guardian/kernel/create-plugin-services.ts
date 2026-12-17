/*
 * Construcción del runtime y de los servicios de la instancia.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { execFile } from "node:child_process";
import * as path from "node:path";
import { createFormatHelpers } from "./create-formatter";
import { createTelegramClient } from "../telegram/infrastructure/client";
import { createPollingLock } from "../telegram/infrastructure/lock";
import { createPollingController } from "../telegram/infrastructure/polling";
import { createTelegramChannel } from "../telegram/adapters/channel.adapter";
import { createTelegramNotificationPort } from "../telegram/adapters/notification.adapter";
import { OpenCodeRuntime } from "../opencode/adapters/runtime.adapter";
import { createEventSupport } from "../opencode/services/event-support.service";
import { createPermissionManager } from "../opencode/services/permission.service";
import { createDecisionAudit } from "../opencode/services/decision-audit.service";
import { createPermissionReport } from "../opencode/services/permission-report.service";
import { createRequestTracking } from "../opencode/services/request-tracking.service";
import { createSessionTree } from "../opencode/services/session-tree.service";
import { createStreamController } from "../opencode/services/stream.service";
import { createDashboard } from "../telegram/services/dashboard.service";
import { FormInteractionService } from "../opencode/forms/form-interaction.service";
import { LlmAnalysisService } from "../integrations/opencode-go/analysis.service";
import { PermissionAutoApprovalService } from "../integrations/opencode-go/auto-approval.service";
import {
  applicationLogDirectory,
  configureFileLogging,
  createLogger,
} from "../shared/logger";
import { isManualLocale, setLocale } from "../shared/i18n/index";
import { firstString } from "../shared/text";
import { normalizeVersion } from "../shared/version";
import { resolvePluginFingerprint, resolvePluginVersion } from "../shared/plugin-version";
import { resolveGitBranch } from "../shared/git";
import { minimalChildEnv } from "../shared/env";
import { CONFIG } from "../shared/config";
import { assertSupportedAdapters } from "./adapter-registry";
import { parseSafePathList, resolveSafeRoots } from "../shared/safe-paths";
import { createAuditLog } from "../opencode/services/audit.service";
import { createSessionWorkspaceGuard } from "../opencode/services/session-workspace.service";
import type { PluginServices } from "./plugin-services";
import {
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

const execFileAsync = (file: string, args: string[], options: any): Promise<string> =>
  new Promise((resolve, reject) => {
    // Los procesos auxiliares no necesitan el token del bot, la clave del LLM
    // ni la contraseña del servidor local: se les pasa un entorno mínimo.
    execFile(file, args, { ...options, env: options?.env ?? minimalChildEnv() }, (error, stdout) => {
      if (error) reject(error);
      else resolve(String(stdout));
    });
  });

export async function createPluginServices(ctx: any): Promise<PluginServices> {
  const workspaceRoot = path.resolve(
    firstString(ctx?.location?.project?.directory, ctx?.location?.directory, process.cwd()),
  );
  // El registro se configura antes de validar adaptadores para que un fallo de
  // configuración inicial también quede en el fichero correspondiente.
  configureFileLogging(workspaceRoot);
  const logger = createLogger();
  assertSupportedAdapters();
  if (applicationLogDirectory()) {
    logger.info(`Registro de aplicación activo en ${applicationLogDirectory()}.`);
  }
  const projectName = path.basename(workspaceRoot) || "Proyecto";
  const initialBranch = resolveGitBranch(workspaceRoot);
  const safePathResolution = resolveSafeRoots(parseSafePathList(CONFIG.SAFE_PATHS), {
    workspaceRoot,
  });
  for (const ignored of safePathResolution.ignored) {
    logger.error(`GUARDIAN_SAFE_PATHS ignorada (${ignored.value}): ${ignored.reason}.`);
  }
  if (safePathResolution.roots.length) {
    logger.info(
      `Rutas seguras adicionales para permisos: ${safePathResolution.roots.join(", ")}`,
    );
  }
  const toolchainResolution = resolveSafeRoots(parseSafePathList(CONFIG.TOOLCHAIN_PATHS), {
    workspaceRoot,
  });
  for (const ignored of toolchainResolution.ignored) {
    logger.error(`GUARDIAN_TOOLCHAIN_PATHS ignorada (${ignored.value}): ${ignored.reason}.`);
  }
  if (toolchainResolution.roots.length) {
    logger.info(`Toolchains de confianza: ${toolchainResolution.roots.join(", ")}`);
  }
  const runtimeVersion = firstString(ctx?.app?.version);
  const runtimeChannel = firstString(ctx?.app?.channel);
  let openCodeVersion = runtimeVersion ? normalizeVersion(runtimeVersion) : "";
  if (!openCodeVersion) {
    const candidates =
      process.platform === "win32" ? ["opencode", "opencode.cmd"] : ["opencode"];
    for (const candidate of candidates) {
      try {
        // Sin bloquear el event loop durante el arranque.
        const stdout = await execFileAsync(candidate, ["--version"], {
          encoding: "utf8",
          timeout: 3000,
          windowsHide: true,
        });
        openCodeVersion = normalizeVersion(stdout.trim());
        if (openCodeVersion) break;
      } catch (error) {
        if (candidate === candidates[candidates.length - 1]) {
          logger.warn("No se pudo detectar la versión de OpenCode:", error);
        }
      }
    }
  }

  const services = {
    ctx,
    logger,
    workspaceRoot,
    safeRoots: safePathResolution.roots,
    toolchainRoots: toolchainResolution.roots,
    projectName,
    initialGitBranch: initialBranch,
    currentGitBranch: initialBranch,
    pluginStartedAtMs: Date.now(),
    openCodeReleaseChannel: runtimeChannel,
    openCodeVersionLabel: openCodeVersion,

    sessionStatesByID: new SessionRegistry(),
    confirmedRootSessionIDs: new Set(),
    runsByRootSessionID: new RunRegistry(),
    agentDisplayNameByAgentID: new AgentDisplayNameRegistry(),
    agentCatalogCache: null,
    expectedAgentChangesBySessionID: new ExpectedAgentChangeRegistry(),
    knownRootSessions: new KnownSessionRegistry(),
    pendingPermissionCardsByToken: new PermissionCardRegistry(),
    decidedPermissionSnapshotsByID: new DecidedPermissionRegistry(),
    finalResultsByToken: new FinalResultRegistry(),
    startedRequestsByToken: new StartRequestRegistry(),
    permissionCardTokenByRequest: new PermissionRequestTokenIndex(),
    permissionCardTokenByGroupKey: new PermissionGroupTokenIndex(),
    capturedToolInputsBySessionAndCall: new ToolInputRegistry(),
    streamingToolInputBuffersBySessionAndCall: new ToolInputStreamBufferRegistry(),
    pendingFormTitleBySessionID: new FormTitleRegistry(),
    unroutedFormTitlesByFormID: new FormTitleRegistry(),
    interruptNoticeSuppressionUntilBySessionID: new InterruptNoticeRegistry(),
    inProcessPollingOwnerKeys: new Set(),
    processedOpenCodeEventIDs: new Set(),
    processedOpenCodeEventOrder: [],

    activeSessionID: "",
    isShuttingDown: false,
    isTelegramReady: false,
    telegramBootstrapFailedPermanently: false,
    isSessionIdleHookRegistered: false,
    isEventStreamRegistered: false,
    eventStreamConnectionCount: 0,
    isReconcilingPermissions: false,
    lastProcessedTelegramUpdateID: 0,
    lastTelegramErrorNoticeAt: 0,
    telegramPollingState: "inactivo",
    hasPollingStarted: false,
    hasNotifiedPollingConflict: false,
    webhookManagementStatus: "no comprobado",
    ownedPollingLock: null,
    abortController: new AbortController(),

    formatter: null as any,
    dashboard: null as any,
    getOrCreateSessionState: () => {
      throw new Error("runtime no inicializado: getOrCreateSessionState");
    },
    getActiveSessionID: () => "",
    branchForDirectory: () => "",
    displayAgent: () => "",
    versionLabel: () => "",
    pluginVersionLabel: () => resolvePluginVersion(),
    pluginFingerprint: () => resolvePluginFingerprint(),
    header: () => "",
    usageFooter: () => "",

    telegramClient: null as any,
    channel: null as any,
    runtime: null as any,
    commandBus: null as any,
    notifications: createTelegramNotificationPort(),
    pollingLockManager: null as any,
    sessionTree: null as any,
    permissionManager: null as any,
    openCodeEvents: null as any,
    telegramUpdates: null as any,
    eventSupport: null as any,
    formInteractions: null as any,
    requestTracking: null as any,
    llmAnalysis: null as any,
    autoApproval: null as any,
    pollingController: null as any,
    streamController: null as any,
    sessionWorkspace: null as any,
    auditLog: createAuditLog(),
    decisionAudit: createDecisionAudit(),
    permissionReport: null as any,
  } as PluginServices;

  // El idioma guardado por /language tiene prioridad sobre el del cliente,
  // salvo que GUARDIAN_LOCALE lo fuerce por entorno. El idioma del cliente se
  // resuelve más adelante, antes del aviso de conexión.
  if (!isManualLocale()) {
    try {
      const storedLocale = await ctx?.storage?.get?.("telegram.locale");
      if (storedLocale === "es" || storedLocale === "en") setLocale(storedLocale, true);
    } catch (error) {
      logger.debug("No se pudo recuperar el idioma persistido:", error);
    }
  }

  const formatter = createFormatHelpers(services);
  services.formatter = formatter;
  services.getOrCreateSessionState = formatter.getOrCreateSessionState;
  services.getActiveSessionID = formatter.getActiveSessionID;
  services.branchForDirectory = formatter.branchForDirectory;
  services.displayAgent = formatter.displayAgent;
  services.versionLabel = formatter.versionLabel;
  services.header = formatter.header;
  services.usageFooter = formatter.usageFooter;

  services.sessionWorkspace = createSessionWorkspaceGuard(services);
  services.telegramClient = createTelegramClient(services);
  services.channel = createTelegramChannel(services);
  services.runtime = new OpenCodeRuntime(services);
  services.pollingLockManager = createPollingLock(services);
  services.permissionReport = createPermissionReport(services);
  if (services.permissionReport.isEnabled()) {
    // Deja constancia de que la variable llegó al proceso y de la ruta real.
    logger.info(
      `[telegram-notify] Informe de permisos activo: ${services.permissionReport.directory()}`,
    );
  }
  services.sessionTree = createSessionTree(services);
  services.permissionManager = createPermissionManager(services);
  services.dashboard = createDashboard(services);
  services.eventSupport = createEventSupport(services);
  services.formInteractions = new FormInteractionService(services);
  services.requestTracking = createRequestTracking(services);
  services.llmAnalysis = new LlmAnalysisService(services);
  services.autoApproval = new PermissionAutoApprovalService(services);
  services.pollingController = createPollingController(services);
  services.streamController = createStreamController(services);

  return services;
}
