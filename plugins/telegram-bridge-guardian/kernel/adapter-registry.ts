/*
 * Registro estático de adaptadores disponibles.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * No hay carga dinámica: un adaptador debe estar compilado y revisado. Añadir
 * uno nuevo consiste en implementar el contrato, registrarlo aquí y añadir su
 * caso en la composición del kernel.
 */
import type { ChannelCapabilities } from "../contracts/channel";
import type { RuntimeCapabilities } from "../contracts/runtime";
import { CONFIG } from "../shared/config";

export type AdapterDescriptor<T> = {
  id: string;
  capabilities: T;
};

export const SUPPORTED_CHANNELS: Readonly<Record<string, AdapterDescriptor<ChannelCapabilities>>> = {
  telegram: {
    id: "telegram",
    capabilities: {
      edit: true,
      delete: true,
      inlineActions: true,
      menu: true,
      pin: true,
      threads: true,
      html: true,
      maxTextLength: 3800,
      maxActionBytes: 64,
    },
  },
};

export const SUPPORTED_RUNTIMES: Readonly<Record<string, AdapterDescriptor<RuntimeCapabilities>>> = {
  opencode: {
    id: "opencode",
    capabilities: {
      sessions: true,
      prompts: true,
      interrupt: true,
      agents: true,
      permissions: true,
      forms: true,
      usage: true,
      storage: true,
      eventStream: true,
    },
  },
};

export function selectedChannelID(): string {
  return CONFIG.GUARDIAN_CHANNEL;
}

export function selectedRuntimeID(): string {
  return CONFIG.GUARDIAN_RUNTIME;
}

export function channelCapabilities(id = selectedChannelID()): ChannelCapabilities {
  const descriptor = SUPPORTED_CHANNELS[id];
  if (!descriptor) {
    throw new Error(
      `canal no soportado: ${id}. Disponibles: ${Object.keys(SUPPORTED_CHANNELS).join(", ")}`,
    );
  }
  return descriptor.capabilities;
}

export function runtimeCapabilities(id = selectedRuntimeID()): RuntimeCapabilities {
  const descriptor = SUPPORTED_RUNTIMES[id];
  if (!descriptor) {
    throw new Error(
      `runtime no soportado: ${id}. Disponibles: ${Object.keys(SUPPORTED_RUNTIMES).join(", ")}`,
    );
  }
  return descriptor.capabilities;
}

/** Valida la configuración antes de crear red, locks o timers. */
export function assertSupportedAdapters(): void {
  channelCapabilities();
  runtimeCapabilities();
}

export function availableChannels(): string[] {
  return Object.keys(SUPPORTED_CHANNELS);
}

export function availableRuntimes(): string[] {
  return Object.keys(SUPPORTED_RUNTIMES);
}
