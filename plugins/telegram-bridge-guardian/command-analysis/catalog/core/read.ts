/*
 * Comandos de lectura POSIX.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { CommandSpec } from "../../registry/types";
import { isBenignExpansion } from "../../paths/containment";
import { POSIX_NATIVE_PLATFORMS } from "../../paths/platform-groups";
import { hasFlag, nonOptionWords } from "../util";
import { readPaths } from "./read-paths";

const POSIX = POSIX_NATIVE_PLATFORMS;

const readOnly = (id: string, summary: string): CommandSpec => ({
  id,
  summary,
  platforms: POSIX,
  baseCapabilities: ["fs.read"],
  handler: (ctx) => readPaths(ctx),
});

export const readCommands: CommandSpec[] = [
  readOnly("cat", "Muestra archivos"),
  readOnly("head", "Muestra el inicio de archivos"),
  readOnly("tail", "Muestra el final de archivos"),
  readOnly("less", "Paginador de lectura"),
  readOnly("more", "Paginador de lectura"),
  readOnly("wc", "Cuenta líneas, palabras y bytes"),
  readOnly("stat", "Muestra metadatos de archivos"),
  readOnly("readlink", "Resuelve enlaces simbólicos"),
  readOnly("cal", "Muestra un calendario"),
  readOnly("file", "Identifica el tipo de archivo"),
  readOnly("ls", "Lista directorios"),
  readOnly("tree", "Lista un árbol de directorios"),
  readOnly("du", "Mide el uso de disco"),
  { id: "df", summary: "Muestra espacio de disco", platforms: POSIX, baseCapabilities: ["system.info"] },
  readOnly("md5sum", "Calcula un hash"),
  readOnly("sha1sum", "Calcula un hash"),
  readOnly("sha256sum", "Calcula un hash"),
  readOnly("cut", "Selecciona campos de texto"),
  readOnly("uniq", "Filtra líneas repetidas"),
  readOnly("cmp", "Compara archivos"),
  readOnly("diff", "Compara archivos"),
  readOnly("nl", "Numera líneas"),
  readOnly("od", "Volcado octal/hexadecimal"),
  readOnly("hexdump", "Volcado hexadecimal"),
  readOnly("strings", "Extrae cadenas de un binario"),
  readOnly("base64", "Codifica o decodifica base64"),
  readOnly("pwd", "Muestra el directorio actual"),
  readOnly("date", "Muestra la fecha"),
  { id: "whoami", summary: "Muestra el usuario actual", baseCapabilities: ["system.info"] },
  { id: "id", summary: "Muestra identidad y grupos", platforms: POSIX, baseCapabilities: ["system.info"] },
  { id: "ps", summary: "Lista procesos", platforms: POSIX, baseCapabilities: ["proc.read"] },
  readOnly("type", "Describe un comando"),
  readOnly("which", "Localiza un ejecutable"),
  {
    // `basename`/`dirname` solo manipulan una cadena: no abren la ruta.
    id: "basename",
    summary: "Extrae el nombre base de una ruta",
    platforms: POSIX,
    baseCapabilities: ["fs.read"],
  },
  {
    id: "dirname",
    summary: "Extrae el directorio de una ruta",
    platforms: POSIX,
    baseCapabilities: ["fs.read"],
  },
  {
    id: "tr",
    summary: "Traduce o elimina caracteres",
    platforms: POSIX,
    baseCapabilities: ["fs.read"],
  },
  {
    id: "paste",
    summary: "Combina líneas de varios archivos",
    platforms: POSIX,
    baseCapabilities: ["fs.read"],
    handler: (ctx) => readPaths(ctx, ["-d", "--delimiters"]),
  },
  {
    id: "echo",
    summary: "Escribe texto",
    baseCapabilities: ["fs.read"],
    handler: (ctx) => {
      for (const word of ctx.args) {
        const resolved = ctx.resolveVariables?.(word.text);
        if (
          word.dynamic &&
          !isBenignExpansion(word.text) &&
          (resolved === null || resolved === undefined || /\$|`/.test(resolved))
        ) {
          ctx.add("unknown", "medio", "usa expansión dinámica", { target: word.text });
        }
        if (word.glob) ctx.add("unknown", "medio", "usa comodines de shell", { target: word.text });
      }
    },
  },
  {
    id: "printf",
    summary: "Escribe texto formateado",
    baseCapabilities: ["fs.read"],
    handler: (ctx) => {
      for (const word of ctx.args) {
        const resolved = ctx.resolveVariables?.(word.text);
        if (
          word.dynamic &&
          !isBenignExpansion(word.text) &&
          (resolved === null || resolved === undefined || /\$|`/.test(resolved))
        ) {
          ctx.add("unknown", "medio", "usa expansión dinámica", { target: word.text });
        }
        if (word.glob) ctx.add("unknown", "medio", "usa comodines de shell", { target: word.text });
      }
    },
  },
  {
    id: "grep",
    summary: "Busca patrones en archivos",
    platforms: POSIX,
    baseCapabilities: ["fs.read"],
    handler: (ctx) => readPaths(ctx, ["-e", "--regexp", "-f", "--file"], 1),
  },
  {
    id: "sort",
    summary: "Ordena líneas",
    platforms: POSIX,
    handler: (ctx) => {
      if (ctx.args.some((word) => word.text.startsWith("--compress-program"))) {
        ctx.add("proc.exec", "crítico", "sort --compress-program ejecuta un programa externo");
        ctx.deny("sort --compress-program ejecuta un programa externo");
        return;
      }
      const output = ctx.optionValue(["-o", "--output"]);
      if (output) ctx.inspectPath(output, "write", "sort escribe la salida");
      readPaths(ctx, ["-k", "--key", "-t", "--field-separator", "-o", "--output"]);
    },
  },
  {
    id: "sed",
    summary: "Editor de flujo",
    platforms: POSIX,
    baseCapabilities: ["fs.read"],
    handler: (ctx) => {
      const flags = new Set(ctx.args.map((word) => word.text));
      const inPlace = flags.has("-i") || [...flags].some((flag) => flag.startsWith("--in-place"));
      if (flags.has("-f") || flags.has("--file") || [...flags].some((flag) => flag.startsWith("--file="))) {
        ctx.add("proc.exec", "crítico", "sed -f ejecuta un script externo que no se puede revisar");
        ctx.deny("sed -f ejecuta un script externo");
        return;
      }
      const scripts = ctx.args.filter((word) => !word.text.startsWith("-")).map((word) => word.text);
      for (const script of scripts.slice(0, 1)) {
        if (/(?:^|[;\s])e(?:\s|;|$)|[0-9$/,]e(?:[;\s]|$)|\/[gpi0-9]*e[gpi0-9]*(?:\s|;|$)/i.test(script)) {
          ctx.add("proc.exec", "crítico", "el script de sed contiene el comando e (ejecuta shell)");
          ctx.deny("el script de sed contiene el comando e");
          return;
        }
      }
      if (inPlace) ctx.add("fs.write", "medio", "sed modifica archivos en sitio");
      for (const word of scripts.slice(1)) {
        ctx.inspectPath(word, inPlace ? "write" : "read", "archivo de sed");
      }
    },
  },
  {
    id: "awk",
    summary: "Procesa texto con awk",
    platforms: POSIX,
    baseCapabilities: ["fs.read"],
    handler: (ctx) => {
      const program = ctx.args.find((word) => !word.text.startsWith("-"))?.text || "";
      if (/\b(?:system|print\s*>|printf\s*>|getline\s*<|\|\s*")/i.test(program)) {
        ctx.add("proc.exec", "alto", "awk puede ejecutar comandos o escribir archivos");
      }
      for (const word of ctx.args) {
        if (word.text.startsWith("-") || word === ctx.args[0]) continue;
        if (word.text.startsWith("/") || word.text.startsWith("./") || word.text.startsWith("../")) {
          ctx.inspectPath(word.text, "read", "archivo de awk");
        }
      }
    },
  },
  {
    id: "find",
    summary: "Busca archivos y ejecuta acciones",
    platforms: POSIX,
    baseCapabilities: ["fs.read"],
    handler: (ctx) => {
      const first = nonOptionWords(ctx.args)[0];
      if (first) ctx.inspectPath(first.text, "read", "directorio de find");
      if (hasFlag(ctx.args, ["-delete"])) {
        ctx.add("fs.delete", "crítico", "find -delete borra archivos");
        ctx.deny("find -delete borra archivos");
      }
      const execIndex = ctx.args.findIndex((word) =>
        ["-exec", "-execdir", "-ok", "-okdir"].includes(word.text),
      );
      if (execIndex >= 0) {
        ctx.add("proc.exec", "alto", "find -exec ejecuta comandos");
        const nested = ctx.args.slice(execIndex + 1).filter((word) => word.text !== ";" && word.text !== "+");
        if (nested.length) ctx.analyzeWords(nested);
      }
      for (const flag of ["-fprint", "-fprint0", "-fls", "-fprintf"]) {
        const index = ctx.args.findIndex((word) => word.text === flag);
        if (index >= 0 && ctx.args[index + 1]) {
          ctx.inspectPath(ctx.args[index + 1]?.text ?? "", "write", "find escribe resultados");
        }
      }
    },
  },
];
