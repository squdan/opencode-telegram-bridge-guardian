/*
 * Contrato común de los handlers de eventos de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Un handler puede registrar varios tipos de evento cuando representan el
 * mismo flujo o solo cambian por una condición mínima. En ese caso se documenta
 * explícitamente en el archivo del handler.
 */
import type { OpenCodeEventServices } from "../kernel/plugin-services";
import type { RuntimeEvent } from "../contracts/runtime";
import type { SessionState } from "./types";

export type OpenCodeEventContext = {
  /** Servicios necesarios para procesar un evento de OpenCode. */
  services: OpenCodeEventServices;
  /** Evento normalizado del contrato. */
  runtimeEvent: RuntimeEvent;
  /** sessionID extraído del evento, si existe. */
  sessionID: string;
  /** Estado de la sesión, si el evento incluye un sessionID verificable. */
  session: SessionState | undefined;
  /** El evento es anterior al arranque del plugin y no debe anunciar ciclos nuevos. */
  staleLifecycle: boolean;
};

export interface OpenCodeEventHandler {
  /** Tipos de evento que activan este handler. */
  readonly types: readonly string[];
  /** Procesa el evento. */
  handle(context: OpenCodeEventContext): Promise<void>;
}

/**
 * Base opcional para handlers. El runtime se inyecta una sola vez.
 */
export abstract class BaseOpenCodeEventHandler implements OpenCodeEventHandler {
  abstract readonly types: readonly string[];
  protected readonly services: OpenCodeEventServices;

  constructor(services: OpenCodeEventServices) {
    this.services = services;
  }

  abstract handle(context: OpenCodeEventContext): Promise<void>;
}
