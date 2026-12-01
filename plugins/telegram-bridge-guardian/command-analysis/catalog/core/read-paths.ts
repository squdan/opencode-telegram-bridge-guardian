/*
 * Lectura de rutas para comandos de texto.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Compartido por coreutils de lectura y aplicaciones de búsqueda. Solo
 * inspecciona rutas; no decide plataforma ni dialecto.
 */
import type { CommandSpec } from "../../registry/types";
import { nonOptionWords } from "../util";

export function readPaths(
  ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0],
  optionsWithValue: string[] = [],
  skipFirst = 0,
): void {
  const words = nonOptionWords(ctx.args, optionsWithValue).slice(skipFirst);
  for (const word of words) {
    if (word.text.startsWith("-")) continue;
    ctx.inspectPath(word.text, "read", `lectura (${ctx.base})`);
  }
}
