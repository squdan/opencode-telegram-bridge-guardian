/*
 * Canal falso para tests de servicios de dominio.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type {
  ChannelCapabilities,
  ChannelPort,
  DeliveryResult,
  InboundEvent,
  OutboundMessage,
} from "../../plugins/telegram-bridge-guardian/contracts/channel.ts";

export type CapturedMessage = { text: string; markup?: any };

export type FakeChannelPort = ChannelPort & {
  emitForTest(event: InboundEvent): Promise<void>;
};

export function makeFakeChannel(sent: CapturedMessage[]): FakeChannelPort {
  let nextID = 1;
  const capabilities: ChannelCapabilities = {
    edit: true,
    delete: false,
    inlineActions: true,
    menu: true,
    pin: true,
    threads: false,
    html: true,
    maxTextLength: 3800,
    maxActionBytes: 64,
  };
  let inbound: ((event: InboundEvent) => Promise<void>) | undefined;
  const markupOf = (message: OutboundMessage): any => {
    const data = message.channelData;
    return data && typeof data === "object" ? (data as { replyMarkup?: unknown }).replyMarkup : undefined;
  };
  return {
    id: "fake",
    capabilities,
    async start(handler) {
      inbound = handler;
    },
    async stop() {
      inbound = undefined;
    },
    async send(message: OutboundMessage): Promise<DeliveryResult> {
      sent.push({ text: message.text, markup: markupOf(message) });
      return { ok: true, messageID: String(nextID++) };
    },
    async edit(_messageID: string, message: OutboundMessage): Promise<DeliveryResult> {
      sent.push({ text: message.text, markup: markupOf(message) });
      return { ok: true };
    },
    async remove() {},
    async answerAction() {},
    async setMenu() {},
    async pin() {
      return true;
    },
    async emitForTest(event: InboundEvent) {
      await inbound?.(event);
    },
  };
}
