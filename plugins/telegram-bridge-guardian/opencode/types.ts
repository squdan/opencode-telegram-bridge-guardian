/*
 * Tipos de dominio de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PermissionRecommendation } from "./policy/permission-risk";
import type { Capability } from "./policy/capabilities";
import type { AutoApprovalIntegrity } from "./policy/auto-approval-policy";
import type { AnalysisSelection, ReasonCode } from "../command-analysis/index.ts";

export type PermissionDecision = "once" | "always" | "reject";

export type SessionOutcome = "" | "succeeded" | "failed" | "interrupted";
export type SessionStatus = "" | "idle" | "busy" | "retry";

export type IdleBackgroundWork = {
  kind: string;
  childSessionID: string;
  command: string;
  startedAt: number;
};

/** Último cambio de agente/modo observado en la sesión. */
export type AgentChange = {
  from: string;
  to: string;
  at: number;
};

/**
 * Turno anterior completo, conservado para el análisis LLM. Solo se envía
 * cuando el agente anterior era `plan` y hubo un cambio plan→build antes de la
 * solicitud actual. Es contexto no confiable: no autoriza nada.
 */
export type PreviousTurnContext = {
  requestText: string;
  resultText: string;
  agentName: string;
  modelName?: string;
  completedAt: number;
};

export type SessionState = {
  sessionID: string;
  // Identificador de la solicitud/run actual. Se usa para separar los logs de
  // distintas solicitudes de la misma sesión.
  logRequestID: string;
  title: string;
  directory: string;
  projectLabel: string;
  parentID: string;
  // Un fork no es un subagente: se trata como una sesión independiente.
  forkOf: string;
  toolNames: Map<string, string>;
  running: boolean;
  // executing: hay una ejecución de modelo en curso. No se deriva solo de
  // session.idle porque puede haber trabajo en segundo plano (shell/subagentes).
  executing: boolean;
  lastOutcome: SessionOutcome;
  status: SessionStatus;
  infoBusy: boolean | null;
  lastActivityAt: number;
  lastIdleAt: number;
  activeShells: Map<string, { command: string; startedAt: number }>;
  pendingInbox: Set<string>;
  idleBackground: Map<string, IdleBackgroundWork>;
  idleHookSeen: boolean;
  infoFetchedAt: number;
  infoFetching: boolean;
  modelName: string;
  agentName: string;
  branchName: string;
  currentText: string;
  // Se acumulan los deltas en fragmentos y se unen solo cuando hace falta,
  // evitando concatenaciones O(n²) en el camino caliente del streaming.
  currentTextChunks: string[];
  lastCompletedText: string;
  // Último turno cerrado (petición + resultado). Se conserva para interpretar
  // continuaciones como «aplica los cambios propuestos» después de un plan.
  lastCompletedTurn: PreviousTurnContext | null;
  // Agente real del run actual, capturado al arrancar y actualizado por
  // session.step.started. Sobrevive a un cambio de modo durante el cierre.
  runAgentName: string;
  // Último cambio de agente/modo, para decidir si el turno anterior es un plan
  // que se ha convertido en build.
  lastAgentChange: AgentChange | null;
  // Solo se activa en el run que empieza después de un cambio plan→build.
  includePlanContextForCurrentRun: boolean;
  // Último mensaje de usuario capturado, para el botón «Mostrar solicitud».
  lastUserRequestText: string;
  lastUserRequestAt: number;
  // Solicitud asociada al run actual (snapshot al arrancar la ejecución).
  runRequestText: string;
  runRequestAt: number;
  // Mensajes de usuario en cola por inboxID. Evita usar el texto de una
  // entrada cancelada como si fuera la solicitud de la ejecución actual.
  pendingUserRequestByInboxID: Map<string, { text: string; createdAt: number }>;
  // Último texto ofrecido con el botón «Mostrar resultado» antes de una
  // pregunta interactiva, para no repetir el mismo aviso.
  lastOfferedResultText: string;
  lastProgressText: string;
  lastProgressAt: number;
  inputTokens: number;
  outputTokens: number;
  totalCost: number;
  usageKnown: boolean;
  completedTasks: number;
  startedAt: number | null;
  // Start notification is delayed briefly so session.step.started can provide
  // the real model/agent before the first Telegram header is rendered.
  startNoticeTimer: ReturnType<typeof setTimeout> | null;
  startNoticeSent: boolean;
  metadataWarningSent: boolean;
};

/**
 * Una solicitud global puede incluir la sesión raíz y varios subagentes,
 * incluso anidados. El aviso de finalización se emite una sola vez por árbol.
 */
export type RunReportCounts = {
  autoApproved: number;
  manualApproved: number;
  manualRejected: number;
  blocked: number;
  denied: number;
  failed: number;
  alreadySettled: number;
};

export type RunReportStatus =
  | { status: "written"; path: string; total: number; counts: RunReportCounts }
  | { status: "disabled" }
  | { status: "error"; error: string };

export type RunState = {
  rootID: string;
  generation: number;
  // Contexto de log de la solicitud que abrió este run.
  logRequestID: string;
  startedAt: number;
  lastActivityAt: number;
  finalPending: boolean;
  finalized: boolean;
  terminalNotified: boolean;
  // El informe de permisos se escribe una sola vez por run.
  reportFlushed: boolean;
  reportStatus: RunReportStatus | null;
  completedAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  outcomes: Map<string, SessionOutcome>;
  finalModel: string;
  finalAgent: string;
  finalTitle: string;
  // Petición y agente del run que se está cerrando. Evita que un run nuevo
  // sobrescriba el contexto del que acaba de terminar.
  requestText: string;
  requestAgentName: string;
  pollCount: number;
  waitAttempted: boolean;
};

export type StoredFinalResult = {
  sessionID: string;
  title: string;
  text: string;
  createdAt: number;
  expiresAt: number;
};

export type StoredStartRequest = {
  sessionID: string;
  title: string;
  text: string;
  createdAt: number;
  startedAt: number;
  expiresAt: number;
};

export type PendingPermissionAutoStatus =
  | "none"
  | "evaluating"
  | "approved"
  | "inactive"
  | "denied"
  /** El LLM recomienda rechazar, pero la decisión sigue siendo manual. */
  | "advisory"
  | "blocked"
  | "failed";

export type PendingPermissionDetail = {
  requestID: string;
  // Resumen redactado original, sin la recomendación determinista.
  baseSummary: string;
  // Texto para el análisis de seguridad: conserva operadores de shell aunque
  // redacte credenciales, para no ocultar la parte peligrosa. Es el que se
  // envía al LLM.
  analysisSummary: string;
  // Texto completo que se muestra en la tarjeta.
  summary: string;
  recommendation: PermissionRecommendation;
  capabilities: Capability[];
  action: string;
  /** Comando original; solo para presentación/auditoría local. */
  command: string;
  /** Comando redactado que se envía al LLM y cuyo hash se verifica. */
  commandForAnalysis?: string;
  commandHash: string;
  /** Resumen determinista de qué quiere hacer, sin mostrar el comando. */
  intent: string;
  cwd?: string;
  /** Directorio usado por el análisis cuando el evento no aporta `cwd`. */
  cwdEffective?: string;
  cwdSource?: "event" | "workspace-fallback";
  integrity: AutoApprovalIntegrity;
  autoStatus: PendingPermissionAutoStatus;
  // Motivo por el que la autoaprobación no actuó, si lo hubo.
  autoReason?: string;
  // Capacidades que impidieron la autoaprobación por política.
  blockedCapabilities?: Capability[];
  // Motivos deterministas asociados al análisis de capacidades.
  capabilityReasons?: string[];
  /** Códigos paralelos a `capabilityReasons`. */
  reasonCodes?: ReasonCode[];
  // Objetivos detectados por el analizador (tests, rutas, toolchain...).
  objectives?: string[];
  /** Plataforma, dialecto, puntuación de support y cobertura del parser. */
  selection?: AnalysisSelection;
  // Evaluación consultiva del LLM. Se muestra en la tarjeta incluso cuando el
  // motor determinista ya bloqueó la autoaprobación.
  llmStatus: "none" | "pending" | "ok" | "failed" | "unavailable";
  llmDecision?: "approve" | "deny" | "ambiguous";
  llmReason?: string;
  llmConfidence?: number;
  llmCapabilities?: string[];
  llmModel?: string;
};

export type PendingPermission = {
  token: string;
  sessionID: string;
  // Una tarjeta puede representar varios Permission.Request independientes.
  // Cada ID se responde por separado: OpenCode no ofrece una respuesta masiva.
  requestIDs: string[];
  details: PendingPermissionDetail[];
  summary: string;
  createdAt: number;
  sourceMessageID: string;
  action: string;
  groupKey: string;
  flushTimer: ReturnType<typeof setTimeout> | null;
  resolving: boolean;
  sent: boolean;
  // ID del mensaje de la tarjeta, para editarla al decidir o al cambiar el
  // estado. Es opcional: si el envío no devolvió ID, se envía confirmación.
  messageID?: number;
  sending: boolean;
  sendAttempts: number;
  alwaysSafe: boolean;
  uncertain: boolean;
  // Recordatorio único para permisos que llevan demasiado tiempo esperando.
  reminded?: boolean;
  // Solicitudes del grupo cuyo análisis de autoaprobación sigue en curso. La
  // tarjeta no se entrega hasta que este contador llegue a cero.
  autoEvaluations: number;
};

/**
 * Snapshot en memoria de una solicitud ya decidida. Permite abrir sus detalles
 * desde la tarjeta de decisión después de retirar la tarjeta pendiente. Nunca
 * se persiste y se borra al iniciar otra petición o al parar el plugin.
 */
export type DecidedPermissionSnapshot = {
  id: string;
  sessionID: string;
  decision: PermissionDecision | "auto";
  decidedAt: number;
  requestIDs: string[];
  details: PendingPermissionDetail[];
  sourceMessageID: string;
  action: string;
  alwaysSafe: boolean;
  createdAt: number;
};
