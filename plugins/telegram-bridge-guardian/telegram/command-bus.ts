/*
 * Bus de comandos de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Implementa el contrato neutro `CommandBus`. Es el único sitio que conoce la
 * precedencia entre formularios, decisiones directas, comandos registrados,
 * comandos desconocidos y texto libre.
 */
import type {
  CommandBus,
  CommandInput,
  CommandReply,
  CommandResult,
} from "../contracts/commands";
import type { PluginServices } from "../kernel/plugin-services";
import type { TelegramCommandRegistry } from "./command-registry";
import type {
  TelegramCommandContext,
  TelegramCommandHandler,
} from "./command-handler";
import type { TelegramMessage, TelegramReplyMarkup } from "./types";
import { DirectPermissionDecisionCommand } from "./commands/direct-permission-decision.command";
import { FreeTextPromptCommand } from "./commands/free-text-prompt.command";
import { UnknownCommand } from "./commands/unknown-command.command";
import type { PermissionDecision } from "../opencode/types";

const DIRECT_PERMISSION_DECISION = new Map<string, PermissionDecision>([
  ["siempre", "always"],
  ["always", "always"],
  ["permitir siempre", "always"],
  ["si", "once"],
  ["sí", "once"],
  ["yes", "once"],
  ["aprobar", "once"],
  ["permitir", "once"],
  ["no", "reject"],
  ["n", "reject"],
  ["rechazar", "reject"],
  ["denegar", "reject"],
  ["cancelar", "reject"],
]);

function telegramMessageOf(input: CommandInput): TelegramMessage {
  const data = input.channelData;
  if (data && typeof data === "object") {
    const direct = (data as { message?: TelegramMessage }).message;
    if (direct) return direct;
    if ("message_id" in data) return data as TelegramMessage;
  }
  return {
    message_id: Number(input.messageID) || 0,
    chat: input.actor.chatID ? { id: Number(input.actor.chatID) || 0, type: "private" } : undefined,
    from: input.actor.userID
      ? { id: Number(input.actor.userID) || 0, language_code: input.actor.locale }
      : undefined,
  };
}

export class TelegramCommandBus implements CommandBus {
  private readonly services: PluginServices;
  private readonly registry: TelegramCommandRegistry;
  private readonly permissionCallback = new DirectPermissionDecisionCommand();
  private readonly freeText = new FreeTextPromptCommand();
  private readonly unknown = new UnknownCommand();

  constructor(services: PluginServices, registry: TelegramCommandRegistry) {
    this.services = services;
    this.registry = registry;
  }

  async execute(input: CommandInput, reply: CommandReply): Promise<CommandResult> {
    this.services.permissionManager.pruneExpiredPermissions();
    this.services.formInteractions.pruneExpiredForms();
    const text = input.text.trim();
    if (!text) return { handled: false };

    if (
      !text.startsWith("/") &&
      (await this.services.formInteractions.captureTextAnswer(
        text,
        this.services.getActiveSessionID?.() || "",
      ))
    ) {
      return { handled: true, action: "form-text" };
    }

    const directDecision = DIRECT_PERMISSION_DECISION.get(text.toLowerCase());
    if (directDecision) {
      await this.permissionCallback.handle(this.services, text, directDecision);
      return { handled: true, action: "permission-direct" };
    }

    const [firstToken, ...rest] = text.split(/\s+/);
    const command = (input.command || firstToken || "").toLowerCase().split("@")[0]!;
    const args = input.args ?? rest.join(" ").trim();
    const handler: TelegramCommandHandler | undefined = this.registry.find(command);
    const context = this.createContext(input, text, command, args, reply);

    if (handler) {
      await handler.execute(context);
      return { handled: true, action: "command" };
    }
    if (command.startsWith("/")) {
      await this.unknown.execute(context);
      return { handled: true, action: "unknown" };
    }
    await this.freeText.execute(context);
    return { handled: true, action: "text" };
  }

  private createContext(
    input: CommandInput,
    text: string,
    command: string,
    args: string,
    reply: CommandReply,
  ): TelegramCommandContext {
    return {
      services: this.services,
      text,
      command,
      args,
      message: telegramMessageOf(input),
      reply: async (replyText: string, replyMarkup?: TelegramReplyMarkup) => {
        const result = await reply({
          text: replyText,
          // Las respuestas de comandos interpolan títulos, IDs y errores no
          // confiables. Se envían como texto plano para que Telegram no
          // interprete etiquetas HTML inyectadas.
          format: "plain",
          ...(replyMarkup ? { channelData: { replyMarkup } } : {}),
        });
        return result.ok;
      },
    };
  }
}
