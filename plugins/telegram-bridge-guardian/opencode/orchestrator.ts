/*
 * Orquestador de eventos de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Hace el preprocesado común (sesión, actividad, staleness) y delega en el
 * handler registrado para la clave del evento normalizado.
 */
import type { OpenCodeEventHandler } from "./event-handler";
import type { PluginServices } from "../kernel/plugin-services";
import type { RuntimeEvent } from "../contracts/runtime";
import { CONFIG } from "../shared/config";
import { createLogRequestID, runWithLogContext } from "../shared/logger";
import { asObject } from "../shared/text";
import { extractSessionID } from "./payload";
import { normalizeOpenCodeEvent } from "./adapters/event-normalizer";
import { runtimeKeyOfEvent } from "./events/runtime-types";
import type { OpenCodeEventRegistry } from "./event-registry";
import { RUNTIME_ACTIVE_KEYS, RUNTIME_ACTIVITY_KEYS } from "./events/classification";

function sessionIDOf(event: RuntimeEvent): string {
  switch (event.type) {
    case "session.updated":
      return event.session.sessionID;
    case "permission.requested":
      return event.request.sessionID;
    case "form.requested":
      return event.form.sessionID;
    case "session.deleted":
      return event.sessionID;
    case "permission.resolved":
    case "form.resolved":
    case "vcs.changed":
      return event.sessionID || "";
    default:
      return String((event as { sessionID?: string }).sessionID || "");
  }
}

export class OpenCodeEventOrchestrator {
  private readonly services: PluginServices;
  private readonly registry: OpenCodeEventRegistry;

  constructor(services: PluginServices, registry: OpenCodeEventRegistry) {
    this.services = services;
    this.registry = registry;
  }

  async dispatchOpenCodeEvent(event: any): Promise<void> {
    if (!event || typeof event.type !== "string") return;
    const data = asObject(event.data ?? event.properties ?? event.payload ?? {});
    const sessionID = extractSessionID(event, data);
    const runtimeEvent = normalizeOpenCodeEvent(event.type, data, sessionID);
    await this.dispatchRuntimeEvent(runtimeEvent);
  }

  async dispatchRuntimeEvent(runtimeEvent: RuntimeEvent): Promise<void> {
    const sessionID = sessionIDOf(runtimeEvent);

    // Aislamiento por workspace: un mismo servidor puede atender varios
    // proyectos. Sin este filtro, sus comandos y rutas acabarían en el
    // Telegram de otro workspace.
    if (
      sessionID &&
      CONFIG.ENFORCE_WORKSPACE_ISOLATION &&
      !(await this.services.sessionWorkspace.isAllowed(sessionID))
    )
      return;

    const session = sessionID ? this.services.getOrCreateSessionState(sessionID) : undefined;
    const staleLifecycle =
      typeof runtimeEvent.createdAt === "number" &&
      runtimeEvent.createdAt < this.services.pluginStartedAtMs - 10000;

    const key = runtimeKeyOfEvent(runtimeEvent);
    const isActivity = RUNTIME_ACTIVITY_KEYS.has(key);
    const isActiveWork = RUNTIME_ACTIVE_KEYS.has(key);

    if (sessionID && isActivity) {
      this.services.sessionTree.noteTreeActivity(sessionID);
    }
    if (session && isActiveWork && key !== "step.started") {
      // Cualquier actividad real mantiene el árbol abierto hasta que llegue
      // una señal de fin, un idle o la reverificación.
      session.executing = true;
      session.running = true;
    }

    const handler: OpenCodeEventHandler | undefined = this.registry.findByRuntimeKey(key);
    if (!handler) {
      if (sessionID) this.services.dashboard?.schedule?.(sessionID);
      return;
    }

    // Cada solicitud abre un contexto de log propio. Las continuaciones de la
    // misma solicitud y los eventos posteriores reutilizan el identificador
    // hasta que arranca otra solicitud en esa sesión.
    if (key === "run.started" && session) {
      const isContinuation =
        session.running && session.startNoticeSent && session.lastOutcome === "";
      if (!isContinuation || !session.logRequestID) {
        session.logRequestID = createLogRequestID();
      }
      if (sessionID) {
        const run = this.services.runsByRootSessionID.get(sessionID);
        if (run && !run.finalized) run.logRequestID = session.logRequestID;
      }
    }
    const logContext = {
      sessionID,
      requestID: session?.logRequestID || "",
    };

    await runWithLogContext(logContext, async () => {
      await handler.handle({
        services: this.services,
        runtimeEvent,
        sessionID,
        session,
        staleLifecycle,
      });
      // Un único punto actualiza el panel fijado: cubre todos los eventos sin
      // que cada handler tenga que acordarse. El propio panel aplica throttling.
      if (sessionID) this.services.dashboard?.schedule?.(sessionID);
    });
  }
}
