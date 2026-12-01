/*
 * Contrato de bus de comandos entrantes.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Un canal entrega un `InboundEvent` normalizado; el bus decide si es un
 * comando registrado, una decisión directa, texto libre o una acción
 * desconocida. El canal no conoce esos flujos.
 */
import type { Actor, DeliveryResult, OutboundMessage } from "./channel";

export type CommandInput = {
  text: string;
  actor: Actor;
  command?: string;
  args?: string;
  messageID?: string;
  /** Datos específicos del canal (por ejemplo, el mensaje nativo). */
  channelData?: unknown;
};

export type CommandResult = {
  handled: boolean;
  action?: string;
};

export type CommandReply = (message: OutboundMessage) => Promise<DeliveryResult>;

export interface CommandBus {
  execute(input: CommandInput, reply: CommandReply): Promise<CommandResult>;
}
