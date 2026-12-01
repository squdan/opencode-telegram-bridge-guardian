/*
 * Agregador de helpers de estado y formato.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Mantiene la forma histórica de `services.formatter`, pero la implementación
 * vive separada en opencode/state.ts y telegram/formatting.ts.
 */
import { createSessionStateHelpers } from "../opencode/state";
import { createTelegramFormatting } from "../telegram/formatting";
import type { PluginServices } from "./plugin-services";

export function createFormatHelpers(services: PluginServices) {
  const state = createSessionStateHelpers(services);
  const formatting = createTelegramFormatting(services, state);
  return { ...state, ...formatting };
}
