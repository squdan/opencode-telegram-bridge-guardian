/*
 * Aplicaciones de búsqueda de texto.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * ripgrep, the_silver_searcher y ack son aplicaciones de terceros, no
 * coreutils. Se separan de `read.ts` para que el eje de aplicación no se
 * mezcle con el de comandos POSIX.
 */
import type { CommandSpec } from "../../registry/types";
import { readPaths } from "../core/read-paths";

export const searchSpecs: CommandSpec[] = [
  {
    id: "rg",
    summary: "Busca con ripgrep",
    baseCapabilities: ["fs.read"],
    handler: (ctx) => {
      if (ctx.args.some((word) => /^--pre(?:=|$)/.test(word.text))) {
        ctx.add("proc.exec", "crítico", "rg --pre ejecuta un programa por cada archivo");
        ctx.deny("rg --pre ejecuta un programa externo");
        return;
      }
      readPaths(ctx, ["-e", "--regexp", "-f", "--file", "-g", "--glob", "-t", "--type"], 1);
    },
  },
  {
    id: "ag",
    summary: "Busca con the_silver_searcher",
    baseCapabilities: ["fs.read"],
    handler: (ctx) => readPaths(ctx, ["-G", "--file-search-regex"], 1),
  },
  {
    id: "ack",
    summary: "Busca con ack",
    baseCapabilities: ["fs.read"],
    handler: (ctx) => readPaths(ctx, ["-e", "--match"], 1),
  },
];
