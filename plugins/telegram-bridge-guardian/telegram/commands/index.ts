/*
 * Registro de handlers de comandos de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El orden y la lista principal salen de `manifest.ts`. Este archivo solo
 * conecta cada nombre con su clase.
 */
import type { TelegramCommandHandler } from "../../telegram/command-handler";
import { AuditCommand } from "./audit.command";
import { AutoApprovalCommand } from "./auto-approval.command";
import { ConfigCommand } from "./config.command";
import { HelpCommand } from "./help.command";
import { InterruptSessionCommand } from "./interrupt-session.command";
import { LanguageCommand } from "./language.command";
import { ListPendingPermissionsCommand } from "./list-pending-permissions.command";
import { ListSessionsCommand } from "./list-sessions.command";
import { NewSessionCommand } from "./new-session.command";
import { PermissionDecisionCommand } from "./permission-decision.command";
import { SendPromptCommand } from "./send-prompt.command";
import { SwitchModeCommand } from "./switch-mode.command";
import { UseSessionCommand } from "./use-session.command";
import { COMMAND_DESCRIPTORS } from "./manifest";

const HANDLERS: Record<string, () => TelegramCommandHandler> = {
  help: () => new HelpCommand(),
  config: () => new ConfigCommand(),
  new: () => new NewSessionCommand(),
  sessions: () => new ListSessionsCommand(),
  use: () => new UseSessionCommand(),
  prompt: () => new SendPromptCommand(),
  mode: () => new SwitchModeCommand(),
  interrupt: () => new InterruptSessionCommand(),
  pending: () => new ListPendingPermissionsCommand(),
  approve: () => new PermissionDecisionCommand(),
  always: () => new PermissionDecisionCommand(),
  reject: () => new PermissionDecisionCommand(),
  autoaprobar: () => new AutoApprovalCommand(),
  audit: () => new AuditCommand(),
  language: () => new LanguageCommand(),
};

export function createTelegramCommandHandlers(): readonly TelegramCommandHandler[] {
  return COMMAND_DESCRIPTORS.map((descriptor) => {
    const factory = HANDLERS[descriptor.command];
    if (!factory) {
      throw new Error(`comando del manifiesto sin handler: ${descriptor.command}`);
    }
    return factory();
  });
}
