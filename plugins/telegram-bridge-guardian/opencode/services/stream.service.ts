/*
 * Stream de eventos, deduplicación, reconexión y reconciliación de permisos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { CONFIG } from "../../shared/config";
import { t } from "../../shared/i18n/index";
import { redactSecrets } from "../../shared/redaction";
import { asObject, firstString } from "../../shared/text";
import { runWithLogContext } from "../../shared/logger";
import { extractRequestID, extractSessionID } from "../payload";
import { sleep, withTimeout } from "../../shared/time";
import { mapWithConcurrency } from "../../shared/async";
import { toItems } from "../adapters/pagination";
import type { PluginServices } from "../../kernel/plugin-services";

export function createStreamController(services: PluginServices) {
  const PRUNE_INTERVAL_MS = 2000;
  const MAX_PENDING_EVENTS = 1000;
  const ACTIVE_PERMISSION_RECONCILE_MS = 15000;
  const pendingEvents: any[] = [];
  let lastPruneAt = 0;
  let drainingEvents = false;
  let droppedEvents = 0;
  let activeReconcileTimer: ReturnType<typeof setInterval> | null = null;
  let lastActiveReconcileErrorAt = 0;

  function prunePeriodicCaches(now: number): void {
    services.permissionManager.pruneToolInputs();
    services.sessionTree.pruneFinalizedRuns();
    services.requestTracking.pruneExpiredRequests(now);
    for (const [sessionID, expected] of services.expectedAgentChangesBySessionID) {
      if (expected.expiresAt < now) services.expectedAgentChangesBySessionID.delete(sessionID);
    }
    for (const [sessionID, until] of services.interruptNoticeSuppressionUntilBySessionID) {
      if (until < now) services.interruptNoticeSuppressionUntilBySessionID.delete(sessionID);
    }
  }

  function shouldProcessEvent(event: any): boolean {
    const now = Date.now();
    // Los deltas de texto/tool input llegan muy seguido: la limpieza de mapas
    // se hace como mucho una vez cada pocos segundos, no por evento.
    if (now - lastPruneAt >= PRUNE_INTERVAL_MS) {
      lastPruneAt = now;
      prunePeriodicCaches(now);
    }
    const eventID = firstString(event?.id);
    if (!eventID) return true;
    if (services.processedOpenCodeEventIDs.has(eventID)) return false;
    services.processedOpenCodeEventIDs.add(eventID);
    services.processedOpenCodeEventOrder.push(eventID);
    if (services.processedOpenCodeEventOrder.length > 2000) {
      // Vaciar por bloques evita un `shift()` O(n) en cada evento.
      const removed = services.processedOpenCodeEventOrder.splice(0, 500);
      for (const id of removed) services.processedOpenCodeEventIDs.delete(id);
    }
    return true;
  }

  async function drainEventQueue(): Promise<void> {
    if (drainingEvents) return;
    drainingEvents = true;
    try {
      while (pendingEvents.length > 0) {
        if (services.isShuttingDown || services.abortController.signal.aborted) {
          pendingEvents.length = 0;
          break;
        }
        const event = pendingEvents.shift();
        const data = asObject(event?.data ?? event?.properties ?? event?.payload ?? {});
        const sessionID = extractSessionID(event, data);
        const state = sessionID ? services.sessionStatesByID.get(sessionID) : undefined;
        await runWithLogContext(
          { sessionID, requestID: state?.logRequestID || "" },
          async () => {
            try {
              await (typeof services.runtime.ingest === "function"
                ? services.runtime.ingest(event)
                : services.openCodeEvents.dispatchOpenCodeEvent(event));
            } catch (error) {
              services.logger.error(
                `Error manejando evento OpenCode ${String(event?.type || "desconocido")}${
                  sessionID ? ` de ${sessionID}` : ""
                }:`,
                error,
              );
              if (CONFIG.REPORT_INTERNAL_ERRORS) {
                void services.telegramClient
                  .sendMessage(
                    t("stream.event_error", {
                      event: String(event?.type || t("common.unknown")),
                      detail: redactSecrets(String(error)),
                    }),
                  )
                  .catch((noticeError: unknown) => {
                    services.logger.warn(
                      "No se pudo avisar del error interno procesando un evento OpenCode:",
                      noticeError,
                    );
                  });
              }
            }
          },
        );
      }
    } finally {
      drainingEvents = false;
    }
  }

  function isPermissionEvent(event: any): boolean {
    const type = firstString(event?.type);
    return type === "permission.asked" || type === "permission.v2.asked";
  }

  function enqueueEvent(event: any): void {
    if (pendingEvents.length >= MAX_PENDING_EVENTS) {
      const permission = isPermissionEvent(event);
      let removed = false;
      if (permission) {
        // Nunca se descarta un permiso si hay algún evento prescindible.
        const index = pendingEvents.findIndex((queued) => !isPermissionEvent(queued));
        if (index >= 0) {
          pendingEvents.splice(index, 1);
          removed = true;
        }
      }
      if (!removed) pendingEvents.shift();
      droppedEvents += 1;
      if (droppedEvents === 1 || droppedEvents % 100 === 0) {
        services.logger.error(
          `Cola de eventos llena (${MAX_PENDING_EVENTS}); se han descartado ${droppedEvents} evento(s) por lentitud de Telegram/OpenCode${permission && !removed ? " (incluido un permiso)" : ""}.`,
        );
      }
    }
    pendingEvents.push(event);
    // No se espera: el bucle de lectura del bus sigue recibiendo eventos aunque
    // Telegram tarde en responder. La cola conserva el orden de procesamiento.
    if (!drainingEvents) {
      void drainEventQueue().catch((error) => {
        services.logger.error("Error drenando la cola de eventos de OpenCode:", error);
      });
    }
  }

  function createEventStream(): AsyncIterable<any> {
    const stream = services.ctx.event.subscribe({ signal: services.abortController.signal });
    if (!stream || typeof stream[Symbol.asyncIterator] !== "function") {
      throw new Error("ctx.event.subscribe no devolvió un AsyncIterable");
    }
    return stream as AsyncIterable<any>;
  }

  async function collectReconcileSessionIDs(): Promise<Set<string>> {
    const ids = new Set<string>([
      ...services.knownRootSessions.keys(),
      ...services.sessionStatesByID.keys(),
    ]);
    if (CONFIG.RECONCILE_MAX_PAGES <= 0 || typeof services.ctx?.session?.list !== "function")
      return ids;
    let cursor: string | undefined;
    const seenCursors = new Set<string>();
    for (let pageNumber = 0; pageNumber < CONFIG.RECONCILE_MAX_PAGES; pageNumber++) {
      if (services.isShuttingDown || services.abortController.signal.aborted) break;
      try {
        const page: any = await withTimeout(
          services.ctx.session.list({
            ...(cursor ? { cursor } : { directory: services.workspaceRoot }),
            limit: 50,
            order: "desc",
            archived: false,
          }),
          CONFIG.RECONCILE_TIMEOUT_MS,
          "session.list",
        );
        const entries = toItems(page);
        for (const entry of entries) {
          const id = firstString(entry?.id, entry?.sessionID);
          if (id) ids.add(id);
        }
        if (Array.isArray(page) || entries.length < 50) break;
        const nextCursor = firstString(
          page?.cursor?.next,
          page?.nextCursor,
          page?.data?.cursor?.next,
        );
        if (!nextCursor || seenCursors.has(nextCursor)) break;
        seenCursors.add(nextCursor);
        cursor = nextCursor;
      } catch (error) {
        services.logger.warn(
          "[telegram-notify] No se pudo ampliar la lista de sesiones para reconciliar permisos:",
          error,
        );
        break;
      }
    }
    return ids;
  }

  async function reconcileSessionPermissions(id: string, reason: string): Promise<void> {
    if (services.isShuttingDown || services.abortController.signal.aborted) return;
    try {
      const result: any = await withTimeout(
        services.ctx.permission.list({ sessionID: id }),
        CONFIG.RECONCILE_TIMEOUT_MS,
        "permission.list",
      );
      if (services.isShuttingDown || services.abortController.signal.aborted) return;
      const entries = toItems(result);
      for (const entry of entries) {
        if (services.isShuttingDown || services.abortController.signal.aborted) return;
        const request = asObject(entry?.permission ?? entry?.request ?? entry);
        const requestID = extractRequestID(request) || extractRequestID(entry);
        if (!requestID || services.permissionCardTokenByRequest.has(`${id}:${requestID}`))
          continue;
        services.logger.debug(
          `[telegram-notify] Permiso ${requestID} recuperado por reconciliación (${reason}).`,
        );
        // Solo se notifica si la lista devolvió un permiso realmente pendiente.
        await services.permissionManager.announcePendingPermission(request, id);
      }
    } catch (error) {
      services.logger.error(
        `No se pudieron reconciliar permisos de ${id} (${reason}):`,
        error,
      );
    }
  }

  async function allowedSessions(ids: Iterable<string>): Promise<string[]> {
    const allowed: string[] = [];
    for (const id of ids) {
      if (!CONFIG.ENFORCE_WORKSPACE_ISOLATION) allowed.push(id);
      else if (await services.sessionWorkspace.isAllowed(id)) allowed.push(id);
    }
    return allowed;
  }

  async function reconcilePermissionsAfterReconnect(): Promise<void> {
    if (!CONFIG.NOTIFY_ON_PERMISSIONS) return;
    if (
      services.isReconcilingPermissions ||
      services.isShuttingDown ||
      services.abortController.signal.aborted ||
      services.telegramBootstrapFailedPermanently
    )
      return;
    if (typeof services.ctx?.permission?.list !== "function") return;
    services.isReconcilingPermissions = true;
    try {
      services.permissionManager.pruneExpiredPermissions();
      const sessionIDs = await collectReconcileSessionIDs();
      const sessions = await allowedSessions(sessionIDs);
      await mapWithConcurrency(sessions, 4, (id) =>
        reconcileSessionPermissions(id, "reconexión"),
      );
    } finally {
      services.isReconcilingPermissions = false;
    }
  }

  /**
   * Red de seguridad para eventos ephemeral perdidos: mientras haya trabajo
   * activo, revisa permission.list cada pocos segundos. La deduplicación por
   * requestID evita tarjetas repetidas.
   */
  async function reconcileActivePermissions(): Promise<void> {
    if (!CONFIG.NOTIFY_ON_PERMISSIONS) return;
    if (
      services.isReconcilingPermissions ||
      services.isShuttingDown ||
      services.abortController.signal.aborted ||
      services.telegramBootstrapFailedPermanently
    )
      return;
    if (typeof services.ctx?.permission?.list !== "function") return;
    const active = new Set<string>();
    for (const [sessionID, state] of services.sessionStatesByID) {
      if (
        state.executing ||
        state.running ||
        state.status === "busy" ||
        state.status === "retry"
      ) {
        active.add(sessionID);
      }
    }
    for (const pending of services.pendingPermissionCardsByToken.values()) {
      if (pending.sessionID) active.add(pending.sessionID);
    }
    if (!active.size) return;
    services.isReconcilingPermissions = true;
    try {
      const sessions = await allowedSessions(active);
      await mapWithConcurrency(sessions, 4, (id) =>
        reconcileSessionPermissions(id, "sesión activa"),
      );
    } finally {
      services.isReconcilingPermissions = false;
    }
  }

  function startActivePermissionReconciliation(): void {
    if (activeReconcileTimer) return;
    activeReconcileTimer = setInterval(() => {
      void reconcileActivePermissions().catch((error: unknown) => {
        const now = Date.now();
        if (now - lastActiveReconcileErrorAt < 60000) return;
        lastActiveReconcileErrorAt = now;
        services.logger.error(
          "[telegram-notify] No se pudieron reconciliar permisos activos:",
          error,
        );
      });
    }, ACTIVE_PERMISSION_RECONCILE_MS);
    (activeReconcileTimer as any).unref?.();
  }

  function stopActivePermissionReconciliation(): void {
    if (!activeReconcileTimer) return;
    clearInterval(activeReconcileTimer);
    activeReconcileTimer = null;
  }

  function stop(): void {
    pendingEvents.length = 0;
    droppedEvents = 0;
    lastPruneAt = 0;
    stopActivePermissionReconciliation();
  }

  async function runEventStreamLoop(): Promise<void> {
    let backoffMs = 1000;
    let lastErrorNoticeAt = 0;
    let stream: AsyncIterable<any> | null = null;
    startActivePermissionReconciliation();

    try {
      while (!services.isShuttingDown && !services.abortController.signal.aborted) {
        if (!stream) {
          try {
            stream = createEventStream();
            services.isEventStreamRegistered = true;
            services.eventStreamConnectionCount += 1;
            backoffMs = 1000;
            services.logger.info("[telegram-notify] Stream de eventos OpenCode suscrito.");
            // El bus no garantiza replay tras una desconexión. En la primera
            // suscripción lo cubre la reconciliación posterior a la hidratación;
            // en reconexiones se lanza sin bloquear el consumo del stream.
            if (services.eventStreamConnectionCount > 1) {
              void reconcilePermissionsAfterReconnect().catch((error) => {
                services.logger.warn(
                  "[telegram-notify] Error reconciliando permisos tras reconectar:",
                  error,
                );
              });
            }
          } catch (error) {
            services.isEventStreamRegistered = false;
            const now = Date.now();
            if (now - lastErrorNoticeAt > 60000) {
              lastErrorNoticeAt = now;
              services.logger.error(
                "[telegram-notify] No se pudo suscribir el stream de eventos:",
                error,
              );
              if (CONFIG.REPORT_INTERNAL_ERRORS) {
                await services.telegramClient.sendMessage(
                  t("stream.subscribe_failed", { detail: redactSecrets(String(error)) }),
                );
              }
            }
            await sleep(backoffMs, services.abortController.signal);
            backoffMs = Math.min(backoffMs * 2, 60000);
            continue;
          }
        }

        try {
          const activeStream = stream as AsyncIterable<any>;
          for await (const event of activeStream) {
            if (services.isShuttingDown || services.abortController.signal.aborted) break;
            if (!shouldProcessEvent(event)) continue;
            enqueueEvent(event);
          }
        } catch (error) {
          if (services.isShuttingDown || services.abortController.signal.aborted) break;
          services.logger.error(
            "[telegram-notify] El stream de eventos OpenCode terminó con error:",
            error,
          );
          const now = Date.now();
          if (CONFIG.REPORT_INTERNAL_ERRORS && now - lastErrorNoticeAt > 60000) {
            lastErrorNoticeAt = now;
            await services.telegramClient.sendMessage(
              t("stream.subscription_lost", { detail: redactSecrets(String(error)) }),
            );
          }
        }

        // El iterador terminó (error o cierre): se recrea tras una espera.
        stream = null;
        services.isEventStreamRegistered = false;
        if (services.isShuttingDown || services.abortController.signal.aborted) break;
        await sleep(backoffMs, services.abortController.signal);
        backoffMs = Math.min(backoffMs * 2, 60000);
      }
    } finally {
      stopActivePermissionReconciliation();
    }
  }

  return {
    shouldProcessEvent,
    createEventStream,
    collectReconcileSessionIDs,
    reconcilePermissionsAfterReconnect,
    reconcileActivePermissions,
    runEventStreamLoop,
    stop,
  };
}
