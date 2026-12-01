/*
 * Detección de capacidades del runtime de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * No todas las versiones exponen las mismas APIs. En vez de asumir, se
 * comprueba el contrato y se degrada con un mensaje explícito.
 */
import type { PluginServices } from "../kernel/plugin-services";

export type OpenCodeCapability =
  | "session.create"
  | "session.prompt"
  | "session.interrupt"
  | "session.switchAgent"
  | "permission.list"
  | "permission.get"
  | "permission.reply"
  | "storage";

const PATHS: Record<OpenCodeCapability, readonly string[]> = {
  "session.create": ["session", "create"],
  "session.prompt": ["session", "prompt"],
  "session.interrupt": ["session", "interrupt"],
  "session.switchAgent": ["session", "switchAgent"],
  "permission.list": ["permission", "list"],
  "permission.get": ["permission", "get"],
  "permission.reply": ["permission", "reply"],
  storage: ["storage", "get"],
};

export function hasCapability(
  services: Pick<PluginServices, "ctx">,
  capability: OpenCodeCapability,
): boolean {
  let current: unknown = services.ctx;
  for (const key of PATHS[capability]) {
    if (!current || typeof current !== "object") return false;
    current = (current as Record<string, unknown>)[key];
  }
  return typeof current === "function";
}

export function capabilitySnapshot(
  services: Pick<PluginServices, "ctx">,
): Record<OpenCodeCapability, boolean> {
  const result = {} as Record<OpenCodeCapability, boolean>;
  for (const capability of Object.keys(PATHS) as OpenCodeCapability[]) {
    result[capability] = hasCapability(services, capability);
  }
  return result;
}
