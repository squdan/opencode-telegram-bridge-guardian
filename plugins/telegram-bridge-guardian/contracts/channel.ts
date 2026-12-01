/*
 * Contrato común de canal de comunicaciones.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Un canal traduce mensajes y acciones neutras a su transporte concreto
 * (Telegram, WhatsApp, consola...). El dominio no conoce el canal: solo este
 * contrato y sus capacidades.
 */

export type ChannelID = string;

export type Actor = {
  /** Identificador estable del remitente dentro del canal. */
  userID: string;
  /** Conversación o sala donde se produce la interacción. */
  chatID: string;
  locale?: string;
  displayName?: string;
};

export type MessageBlock = {
  type: "text" | "code" | "section";
  text: string;
  title?: string;
};

export type ActionPayload =
  | {
      kind: "permission";
      token: string;
      decision: "once" | "always" | "reject";
      requestIDs: string[];
    }
  | { kind: "command"; name: string; args?: string }
  | { kind: "form"; formID: string; field: string; value: string }
  | { kind: "custom"; id: string; data: string };

export type Action = {
  id: string;
  label: string;
  tone?: "primary" | "danger" | "neutral";
  payload: ActionPayload;
};

export type OutboundMessage = {
  /**
   * Texto ya presentado por el renderer. `html` solo lo interpretan los
   * canales que lo declaren en sus capacidades; el resto lo trata como texto.
   */
  text: string;
  format?: "html" | "plain";
  blocks?: MessageBlock[];
  actions?: Action[];
  /**
   * Datos opcionales específicos del canal. El dominio nunca los interpreta:
   * sirven para que un renderer especializado entregue botones nativos.
   */
  channelData?: unknown;
  threadID?: string;
  silent?: boolean;
  critical?: boolean;
};

export type DeliveryResult = {
  ok: boolean;
  messageID?: string;
  error?: string;
};

export type MenuCommand = {
  command: string;
  description: string;
};

export type InboundEvent =
  | {
      type: "message";
      text: string;
      actor: Actor;
      messageID: string;
      receivedAt: number;
    }
  | {
      type: "command";
      name: string;
      args: string;
      actor: Actor;
      messageID: string;
    }
  | {
      type: "action";
      actionID: string;
      payload: ActionPayload;
      actor: Actor;
      messageID?: string;
    };

export type ChannelCapabilities = {
  edit: boolean;
  delete: boolean;
  inlineActions: boolean;
  menu: boolean;
  pin: boolean;
  threads: boolean;
  html: boolean;
  maxTextLength: number;
  maxActionBytes: number;
};

export type InboundHandler = (event: InboundEvent) => Promise<void>;

export interface ChannelPort {
  readonly id: ChannelID;
  readonly capabilities: ChannelCapabilities;
  start(handler?: InboundHandler): Promise<void>;
  stop(): Promise<void>;
  send(message: OutboundMessage): Promise<DeliveryResult>;
  edit(messageID: string, message: OutboundMessage): Promise<DeliveryResult>;
  remove(messageID: string): Promise<void>;
  answerAction(actionID: string, text: string): Promise<void>;
  setMenu?(commands: readonly MenuCommand[]): Promise<void>;
  pin?(messageID: string): Promise<boolean>;
}
