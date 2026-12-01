/*
 * Adaptador de OpenCode: hooks, stream, hidratación y reconciliación.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginComponent } from "../shared/types";
import type { PluginServices } from "../kernel/plugin-services";
import { runWithLogContext } from "../shared/logger";
import { firstString } from "../shared/text";
import { listRecentRootSessions } from "./services/session-catalog.service";
import { OpenCodeEventOrchestrator } from "./orchestrator";
import { RuntimeEventRouter } from "./runtime-event-router";
import type { OpenCodeEventRegistry } from "./event-registry";

export class OpenCodeAdapter implements PluginComponent {
  private readonly orchestrator: OpenCodeEventOrchestrator;
  private readonly router: RuntimeEventRouter;

  constructor(
    private readonly services: PluginServices,
    events: OpenCodeEventRegistry,
  ) {
    this.orchestrator = new OpenCodeEventOrchestrator(services, events);
    this.router = new RuntimeEventRouter((event) =>
      this.orchestrator.dispatchRuntimeEvent(event),
    );
    this.services.openCodeEvents = this.orchestrator;
  }

  async start(): Promise<void> {
    await this.services.runtime.start((event) => this.router.handle(event));
    await this.registerIdleHook();

    if (typeof this.services.ctx?.event?.subscribe === "function") {
      void this.services.streamController.runEventStreamLoop().catch((error: unknown) => {
        this.services.logger.error("El bucle del stream de eventos terminó inesperadamente:", error);
      });
    } else {
      this.services.isEventStreamRegistered = false;
      this.services.logger.error(
        "ctx.event.subscribe no está disponible: no se recibirán eventos de ciclo de vida.",
      );
    }

    try {
      const recent = await listRecentRootSessions(this.services);
      if (recent.length === 1) this.services.activeSessionID = recent[0]!.sessionID;
      else if (recent.length > 1) {
        this.services.logger.info(
          "Hay varias sesiones; no se selecciona ninguna automáticamente. Usa /sessions y /use <id> desde Telegram.",
        );
      }
      void this.services.streamController
        .reconcilePermissionsAfterReconnect()
        .catch((error: unknown) => {
          this.services.logger.error("Error reconciliando permisos iniciales:", error);
        });

      // Los formularios pendientes se notifican cuando Telegram está listo.
      this.services.formInteractions.scheduleStartupReconcile();
    } catch (error) {
      this.services.logger.error("No se pudieron hidratar las sesiones iniciales:", error);
    }
  }

  async stop(): Promise<void> {
    const services = this.services;
    services.streamController?.stop?.();
    services.dashboard?.reset?.();
    if (services.permissionReport?.isEnabled?.()) {
      services.permissionReport?.flushAll?.("plugin-stop");
    }
    services.permissionReport?.clearAll?.();
    services.eventSupport.clearAllRequestHistory();
    services.formInteractions.stop();
    for (const session of services.sessionStatesByID.values()) {
      services.eventSupport.clearStartNoticeTimer(session);
    }
    for (const run of services.runsByRootSessionID.values()) {
      if (run.timer) clearTimeout(run.timer);
    }
    services.runsByRootSessionID.clear();
    services.expectedAgentChangesBySessionID.clear();
    services.interruptNoticeSuppressionUntilBySessionID.clear();
    services.sessionStatesByID.clear();
    services.knownRootSessions.clear();
    services.confirmedRootSessionIDs.clear();
    services.processedOpenCodeEventIDs.clear();
    services.processedOpenCodeEventOrder.length = 0;
    services.agentCatalogCache = null;
    services.isEventStreamRegistered = false;
    services.logger.info("OpenCode detenido: estado local limpiado.");
  }

  private async registerIdleHook(): Promise<void> {
    const ctx = this.services.ctx;
    if (typeof ctx?.session?.hook !== "function") {
      this.services.logger.warn(
        "ctx.session.hook no está disponible: el cierre se basará en eventos y session.get.",
      );
      return;
    }
    try {
      await ctx.session.hook("experimental.idle", async (input: any) => {
        const sessionID = firstString(input?.sessionID, input?.sessionId, input?.session?.id);
        const state = sessionID ? this.services.sessionStatesByID.get(sessionID) : undefined;
        runWithLogContext({ sessionID, requestID: state?.logRequestID || "" }, () => {
          try {
            this.services.sessionTree.handleExperimentalIdle(input);
          } catch (error) {
            this.services.logger.error(
              `Error procesando experimental.idle${sessionID ? ` (${sessionID})` : ""}:`,
              error,
            );
          }
        });
      });
      this.services.isSessionIdleHookRegistered = true;
    } catch (error) {
      this.services.isSessionIdleHookRegistered = false;
      this.services.logger.warn(
        "No se pudo registrar session.hook('experimental.idle'); se usará el fallback por eventos:",
        error,
      );
    }
  }
}
