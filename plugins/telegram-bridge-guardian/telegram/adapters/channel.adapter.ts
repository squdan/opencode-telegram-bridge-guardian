/*
 * Canal Telegram: implementación del contrato de comunicaciones.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La recepción de updates y el polling siguen viviendo en `TelegramAdapter`,
 * que es el componente de ciclo de vida. Este adaptador expone el transporte
 * de salida y las capacidades del canal para que el dominio no dependa de la
 * Bot API.
 */
import type {
  ChannelCapabilities,
  ChannelPort,
  DeliveryResult,
  InboundHandler,
  MenuCommand,
  OutboundMessage,
} from "../../contracts/channel";
import type { PluginServices } from "../../kernel/plugin-services";
import { channelCapabilities } from "../../kernel/adapter-registry";
import type { TelegramReplyMarkup } from "../types";

function replyMarkupOf(message: OutboundMessage): TelegramReplyMarkup | undefined {
  const data = message.channelData;
  if (!data || typeof data !== "object") return undefined;
  const markup = (data as { replyMarkup?: unknown }).replyMarkup;
  return markup && typeof markup === "object" ? (markup as TelegramReplyMarkup) : undefined;
}

export class TelegramChannel implements ChannelPort {
  readonly id = "telegram";
  readonly capabilities: ChannelCapabilities;
  private inbound: InboundHandler | undefined;
  private readonly services: PluginServices;

  constructor(services: PluginServices) {
    this.services = services;
    this.capabilities = channelCapabilities("telegram");
  }

  async start(handler?: InboundHandler): Promise<void> {
    // El ciclo de vida (polling, lock y webhook) lo gestiona TelegramAdapter.
    this.inbound = handler;
  }

  async stop(): Promise<void> {
    this.inbound = undefined;
  }

  /** Reservado para el orquestador de entrada de una futura implementación. */
  inboundHandler(): InboundHandler | undefined {
    return this.inbound;
  }

  async send(message: OutboundMessage): Promise<DeliveryResult> {
    const result = await this.services.telegramClient.sendMessageEx(
      message.text,
      replyMarkupOf(message),
      {
        parseMode: message.format === "html" ? "HTML" : undefined,
        disableNotification: message.silent === true,
        critical: message.critical === true,
      },
    );
    return {
      ok: result.ok,
      ...(result.messageId ? { messageID: String(result.messageId) } : {}),
    };
  }

  async edit(messageID: string, message: OutboundMessage): Promise<DeliveryResult> {
    const id = Number(messageID);
    if (!Number.isFinite(id)) return { ok: false, error: "messageID inválido" };
    const result = await this.services.telegramClient.editMessageText(
      id,
      message.text,
      replyMarkupOf(message),
      { parseMode: message.format === "html" ? "HTML" : undefined },
    );
    return { ok: result.ok };
  }

  async remove(messageID: string): Promise<void> {
    // La Bot API no ofrece borrado en el cliente actual. Se deja el mensaje
    // como registro; el dominio no depende de que exista borrado.
    this.services.logger.debug(`Telegram no elimina el mensaje ${messageID}; se conserva.`);
  }

  async answerAction(actionID: string, text: string): Promise<void> {
    await this.services.telegramClient.answerCallback(actionID, text);
  }

  async setMenu(commands: readonly MenuCommand[]): Promise<void> {
    await this.services.telegramClient.setMyCommands(
      commands.map(({ command, description }) => ({ command, description })),
    );
  }

  async pin(messageID: string): Promise<boolean> {
    const id = Number(messageID);
    if (!Number.isFinite(id)) return false;
    return this.services.telegramClient.pinChatMessage(id);
  }
}

export function createTelegramChannel(services: PluginServices): ChannelPort {
  return new TelegramChannel(services);
}
