/*
 * Manifiesto único de comandos de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El menú, la ayuda y el registro de handlers se derivan de esta lista. Añadir
 * un comando consiste en una entrada aquí y su handler en `index.ts`.
 */
import type { I18nKey } from "../../shared/i18n/index";

export type CommandDescriptor = {
  /** Nombre sin la barra, tal como lo espera Telegram. */
  command: string;
  descriptionKey: I18nKey;
  /** Uso visible en /help. */
  usage: string;
  order: number;
};

const DESCRIPTORS = [
  { command: "help", descriptionKey: "cmd.help", usage: "/help", order: 10 },
  { command: "config", descriptionKey: "cmd.config", usage: "/config", order: 30 },
  { command: "new", descriptionKey: "cmd.new", usage: "/new [título]", order: 40 },
  { command: "sessions", descriptionKey: "cmd.sessions", usage: "/sessions", order: 50 },
  { command: "use", descriptionKey: "cmd.use", usage: "/use <id>", order: 60 },
  { command: "prompt", descriptionKey: "cmd.prompt", usage: "/prompt <texto>", order: 70 },
  { command: "mode", descriptionKey: "cmd.mode", usage: "/mode [plan|build]", order: 80 },
  { command: "interrupt", descriptionKey: "cmd.interrupt", usage: "/interrupt", order: 90 },
  { command: "pending", descriptionKey: "cmd.pending", usage: "/pending", order: 100 },
  { command: "approve", descriptionKey: "cmd.approve", usage: "/approve <id>", order: 110 },
  { command: "always", descriptionKey: "cmd.always", usage: "/always <id>", order: 120 },
  { command: "reject", descriptionKey: "cmd.reject", usage: "/reject <id>", order: 130 },
  { command: "autoaprobar", descriptionKey: "cmd.autoaprobar", usage: "/autoaprobar", order: 140 },
  { command: "audit", descriptionKey: "cmd.audit", usage: "/audit [n]", order: 150 },
  { command: "language", descriptionKey: "cmd.language", usage: "/language [es|en|auto]", order: 160 },
] as const satisfies readonly CommandDescriptor[];

export const COMMAND_DESCRIPTORS: readonly CommandDescriptor[] = [...DESCRIPTORS].sort(
  (left, right) => left.order - right.order,
);

export function commandNames(): string[] {
  return COMMAND_DESCRIPTORS.map((descriptor) => descriptor.command);
}
