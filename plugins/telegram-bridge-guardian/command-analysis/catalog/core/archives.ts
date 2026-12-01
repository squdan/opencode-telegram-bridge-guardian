/*
 * Archivos comprimidos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { CommandSpec } from "../../registry/types";
import { flagSet, nonOptionWords, optionText } from "../util";

const tarSpec: CommandSpec = {
  id: "tar",
  summary: "Archivos tar",
  baseCapabilities: ["fs.read"],
  handler: (ctx) => {
    const flags = flagSet(ctx.args);
    const extract = flags.has("-x") || [...flags].some((flag) => flag.startsWith("--extract"));
    const create = flags.has("-c") || [...flags].some((flag) => flag.startsWith("--create"));
    const list = flags.has("-t") || [...flags].some((flag) => flag.startsWith("--list"));

    const combinedF = ctx.args.findIndex((word) => /^-[^-]*f/.test(word.text));
    const archive =
      optionText(ctx.args, ["-f", "--file"]) ||
      (combinedF >= 0 ? ctx.args[combinedF + 1]?.text : undefined) ||
      ctx.args.find((word) => /\.(?:tar|tgz|tbz2?|txz|zip|gz|xz|zst)$/i.test(word.text))?.text;
    if (archive) ctx.inspectPath(archive, "read", "archivo tar de entrada");

    const directory = optionText(ctx.args, ["-C", "--directory"]);
    if (directory) ctx.inspectPath(directory, extract ? "write" : "read", "directorio de tar");

    if (extract) ctx.add("fs.write", "medio", "extrae archivos de un tar");
    if (create) ctx.add("fs.read", "bajo", "empaqueta archivos en un tar");
    if (list) ctx.add("fs.read", "bajo", "lista el contenido de un tar");

    if (flags.has("--to-command") || ctx.args.some((word) => word.text.startsWith("--to-command"))) {
      ctx.add("proc.exec", "alto", "tar --to-command ejecuta un programa por cada archivo");
    }
    if (flags.has("--use-compress-program") || ctx.args.some((word) => word.text.startsWith("--use-compress-program"))) {
      ctx.add("proc.exec", "alto", "tar --use-compress-program ejecuta un programa externo");
    }

    if (extract || create) {
      for (const word of nonOptionWords(ctx.args, ["-f", "--file", "-C", "--directory"]).slice(1)) {
        ctx.inspectPath(word.text, extract ? "write" : "read", "miembro de tar");
      }
    }
    ctx.objective(extract ? "write" : "read", `Trabajar con un archivo tar (${archive || "sin nombre"})`);
  },
};

const zipSpec: CommandSpec = {
  id: "zip",
  summary: "Crea archivos zip",
  baseCapabilities: ["fs.write"],
  handler: (ctx) => {
    const words = nonOptionWords(ctx.args, ["-x", "-i"]);
    const archive = words[0];
    if (archive) ctx.inspectPath(archive.text, "write", "archivo zip de salida");
    for (const word of words.slice(1)) ctx.inspectPath(word.text, "read", "archivo a comprimir");
    ctx.objective("write", `Crear un archivo zip (${archive?.text || "sin nombre"})`);
  },
};

const unzipSpec: CommandSpec = {
  id: "unzip",
  summary: "Extrae archivos zip",
  baseCapabilities: ["fs.read", "fs.write"],
  handler: (ctx) => {
    const archive = nonOptionWords(ctx.args)[0];
    if (archive) ctx.inspectPath(archive.text, "read", "archivo zip de entrada");
    const directory = optionText(ctx.args, ["-d"]);
    if (directory) ctx.inspectPath(directory, "write", "directorio de extracción");
    ctx.add("fs.write", "medio", "extrae archivos de un zip");
  },
};

const compressorSpec = (id: string, summary: string): CommandSpec => ({
  id,
  summary,
  baseCapabilities: ["fs.read"],
  handler: (ctx) => {
    const flags = flagSet(ctx.args);
    const toStdout = flags.has("-c") || flags.has("--stdout");
    const output = optionText(ctx.args, ["-o", "--output"]);
    if (output) ctx.inspectPath(output, "write", `${id} escribe la salida`);
    for (const word of nonOptionWords(ctx.args, ["-o", "--output", "-S", "--suffix"])) {
      ctx.inspectPath(word.text, "read", `${id} lee un archivo`);
      if (!toStdout) ctx.add("fs.write", "medio", `${id} modifica o crea archivos`);
    }
  },
});

export const archiveSpecs: CommandSpec[] = [
  tarSpec,
  zipSpec,
  unzipSpec,
  compressorSpec("gzip", "Comprime con gzip"),
  compressorSpec("gunzip", "Descomprime gzip"),
  compressorSpec("xz", "Comprime con xz"),
  compressorSpec("unxz", "Descomprime xz"),
  compressorSpec("zstd", "Comprime con zstd"),
  compressorSpec("bzip2", "Comprime con bzip2"),
  compressorSpec("bunzip2", "Descomprime bzip2"),
];
