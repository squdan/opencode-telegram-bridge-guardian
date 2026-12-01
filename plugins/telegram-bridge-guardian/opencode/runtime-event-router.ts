/*
 * Router de eventos normalizados.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Es el punto donde el kernel decide qué hacer con un `RuntimeEvent`. La
 * selección del handler ya se hace por tipo/pista normalizada, no por el
 * nombre nativo del evento.
 */
import type { RuntimeEvent } from "../contracts/runtime";

export type NormalizedEventHandler = (event: RuntimeEvent) => Promise<void>;

export class RuntimeEventRouter {
  private readonly dispatch: NormalizedEventHandler | undefined;

  constructor(dispatch?: NormalizedEventHandler) {
    this.dispatch = dispatch;
  }

  async handle(event: RuntimeEvent): Promise<void> {
    await this.dispatch?.(event);
  }
}
