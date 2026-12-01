/*
 * Adaptador de Telegram: orquesta comandos y polling.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginComponent } from "../shared/types";
import type { PluginServices } from "../kernel/plugin-services";
import { TelegramUpdateOrchestrator } from "./orchestrator";
import { publishCommandMenu } from "./services/command-menu.service";
import type { TelegramCommandRegistry } from "./command-registry";

export class TelegramAdapter implements PluginComponent {
  private readonly orchestrator: TelegramUpdateOrchestrator;

  constructor(
    private readonly services: PluginServices,
    commands: TelegramCommandRegistry,
  ) {
    this.orchestrator = new TelegramUpdateOrchestrator(services, commands);
    this.services.telegramUpdates = this.orchestrator;
  }

  async start(): Promise<void> {
    // No bloquea la carga del plugin esperando a la red.
    void this.services.pollingController
      .bootstrapTelegram({
        onLocaleReady: () => publishCommandMenu(this.services),
      })
      .then(() => {
        if (this.services.isTelegramReady) {
          return this.services.llmAnalysis.initialize();
        }
        return undefined;
      })
      .catch((error: unknown) => {
        this.services.logger.error("No se pudo completar el arranque de Telegram/LLM:", error);
      });
  }

  async stop(): Promise<void> {
    this.services.dashboard?.stop?.();
    this.services.abortController.abort();
    await this.services.pollingController.flushOffsetPersistence();
    this.services.pollingLockManager.release();
    this.services.telegramPollingState = "inactivo";
    this.services.hasPollingStarted = false;
    this.services.logger.info("Telegram detenido.");
  }
}
