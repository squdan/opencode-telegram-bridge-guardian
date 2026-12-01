/*
 * Resolutor ESM para pruebas: permite importar módulos TypeScript del plugin
 * que usan imports relativos sin extensión (estilo bundler).
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    // Algunos módulos tienen nombres con puntos (`permission.service`,
    // `audit.command`). Se comprueba primero la ruta literal y, si no existe,
    // se prueban las extensiones aunque el especificador acabe en `.service`.
    const direct = new URL(specifier, context.parentURL);
    if (existsSync(fileURLToPath(direct))) return nextResolve(direct.href, context);
    for (const extension of [".ts", ".tsx", ".mjs", ".js"]) {
      const url = new URL(`${specifier}${extension}`, context.parentURL);
      if (existsSync(fileURLToPath(url))) return nextResolve(url.href, context);
    }
  }
  return nextResolve(specifier, context);
}
