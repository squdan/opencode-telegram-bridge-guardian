/*
 * Tipos genéricos compartidos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Componente del ciclo de vida del plugin. */
export interface PluginComponent {
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** Logger común con redacción y contexto. */
export interface Logger {
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}
