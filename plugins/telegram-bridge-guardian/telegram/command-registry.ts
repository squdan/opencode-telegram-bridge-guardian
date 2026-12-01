/*
 * Registro de comandos de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { TelegramCommandHandler } from "./command-handler";

export class TelegramCommandRegistry {
  private readonly handlersByCommand = new Map<string, TelegramCommandHandler>();

  constructor(handlers: readonly TelegramCommandHandler[]) {
    for (const handler of handlers) {
      for (const name of handler.names) {
        this.handlersByCommand.set(name.toLowerCase(), handler);
      }
    }
  }

  find(command: string): TelegramCommandHandler | undefined {
    return this.handlersByCommand.get(command.toLowerCase());
  }

  all(): readonly TelegramCommandHandler[] {
    return [...new Set(this.handlersByCommand.values())];
  }
}
