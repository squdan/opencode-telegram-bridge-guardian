/*
 * Kernel del plugin: composición y ciclo de vida, agnóstico de Telegram/OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginComponent } from "../shared/types";
import { createLogger } from "../shared/logger";

const logger = createLogger();

export class PluginKernel {
  private readonly components: readonly PluginComponent[];

  constructor(components: readonly PluginComponent[]) {
    this.components = components;
  }

  async start(): Promise<() => Promise<void>> {
    const started: PluginComponent[] = [];
    for (const component of this.components) {
      try {
        await component.start();
        started.push(component);
      } catch (error) {
        const name = component.constructor?.name || "componente desconocido";
        logger.error(`Error iniciando ${name} del plugin:`, error);
        // Un arranque parcial no debe dejar polling, stream, locks ni timers
        // activos: se detienen los componentes ya iniciados en orden inverso.
        for (const startedComponent of started.reverse()) {
          try {
            await startedComponent.stop();
          } catch (stopError) {
            logger.error(
              "Error deteniendo un componente tras un arranque fallido:",
              stopError,
            );
          }
        }
        throw error;
      }
    }
    return () => this.stop();
  }

  private async stop(): Promise<void> {
    for (const component of [...this.components].reverse()) {
      try {
        await component.stop();
      } catch (error) {
        logger.error("Error deteniendo un componente del plugin:", error);
      }
    }
    logger.info("Plugin descargado.");
  }
}
