/*
 * Contrato común de los comandos de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Cada comando vive en su propio archivo y expone una clase que implementa
 * `TelegramCommandHandler`. La orquestadora solo conoce este contrato: no
 * contiene lógica de negocio de cada comando.
 */
import type { TelegramCommandServices } from "../kernel/plugin-services";
import type { TelegramMessage, TelegramReplyMarkup } from "./types";

export type TelegramCommandContext = {
  /** Servicios necesarios para ejecutar un comando de Telegram. */
  services: TelegramCommandServices;
  /** Texto completo recibido, ya recortado. */
  text: string;
  /** Comando normalizado, por ejemplo `/use`. */
  command: string;
  /** Argumentos posteriores al comando, sin recortar internamente. */
  args: string;
  /** Mensaje original de Telegram. */
  message: TelegramMessage;
  /** Envía una respuesta al chat autorizado. */
  reply: (text: string, replyMarkup?: TelegramReplyMarkup) => Promise<boolean>;
};

export interface TelegramCommandHandler {
  /** Nombres y alias que activan este comando. */
  readonly names: readonly string[];
  /** Descripción breve para /help y documentación. */
  readonly description: string;
  /**
   * Ejecuta el comando. Debe validar sus propios argumentos y responder con el
   * resultado real de OpenCode; nunca debe afirmar un éxito no confirmado.
   */
  execute(context: TelegramCommandContext): Promise<void>;
}

/**
 * Base opcional para comandos. Aporta helpers sin imponer lógica de negocio.
 */
export abstract class BaseTelegramCommand implements TelegramCommandHandler {
  abstract readonly names: readonly string[];
  abstract readonly description: string;

  abstract execute(context: TelegramCommandContext): Promise<void>;

  protected async reply(
    context: TelegramCommandContext,
    text: string,
    replyMarkup?: TelegramReplyMarkup,
  ): Promise<boolean> {
    return context.reply(text, replyMarkup);
  }

  protected activeSessionID(context: TelegramCommandContext): string {
    return context.services.getActiveSessionID();
  }
}
