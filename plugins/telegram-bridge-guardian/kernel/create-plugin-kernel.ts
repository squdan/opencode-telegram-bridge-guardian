/*
 * Composición de los adaptadores y del kernel.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "./plugin-services";
import { createOpenCodeEventHandlers } from "../opencode/events/index";
import { OpenCodeEventRegistry } from "../opencode/event-registry";
import { OpenCodeAdapter } from "../opencode/opencode-adapter";
import { createTelegramCommandHandlers } from "../telegram/commands/index";
import { TelegramCommandRegistry } from "../telegram/command-registry";
import { TelegramAdapter } from "../telegram/telegram-adapter";
import { TelegramCommandBus } from "../telegram/command-bus";
import { PluginKernel } from "./plugin-kernel";
import { selectedChannelID, selectedRuntimeID } from "./adapter-registry";

export function createPluginKernel(services: PluginServices): PluginKernel {
  const channelID = selectedChannelID();
  const runtimeID = selectedRuntimeID();

  // La selección es estática y explícita. Un adaptador no compilado no se
  // improvisa: el registro ya ha fallado al arrancar.
  if (runtimeID !== "opencode") {
    throw new Error(`runtime no implementado en esta distribución: ${runtimeID}`);
  }
  if (channelID !== "telegram") {
    throw new Error(`canal no implementado en esta distribución: ${channelID}`);
  }

  const commandRegistry = new TelegramCommandRegistry(createTelegramCommandHandlers());
  services.commandBus = new TelegramCommandBus(services, commandRegistry);
  const eventRegistry = new OpenCodeEventRegistry(createOpenCodeEventHandlers(services));
  const runtime = new OpenCodeAdapter(services, eventRegistry);
  const channel = new TelegramAdapter(services, commandRegistry);

  services.logger.info(
    `[telegram-notify] Adaptadores activos: canal=${channelID}, runtime=${runtimeID}.`,
  );

  return new PluginKernel([runtime, channel]);
}
