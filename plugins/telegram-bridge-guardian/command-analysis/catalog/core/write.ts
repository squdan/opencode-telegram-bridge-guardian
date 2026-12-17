/*
 * Comandos que modifican el sistema de archivos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { CommandSpec } from "../../registry/types";
import type { Word } from "../../syntax/ast";
import { POSIX_NATIVE_PLATFORMS } from "../../paths/platform-groups";
import { flagSet, nonOptionWords } from "../util";

const POSIX = POSIX_NATIVE_PLATFORMS;

function hasWildcard(words: Word[]): boolean {
  return words.some((word) => /[*?[\]{}]/.test(word.text));
}

function copyLike(
  id: string,
  summary: string,
  optionsWithValue: string[] = [],
): CommandSpec {
  return {
    id,
    summary,
    platforms: POSIX,
    baseCapabilities: ["fs.write"],
    handler: (ctx) => {
      const words = nonOptionWords(ctx.args, optionsWithValue);
      if (!words.length) return;
      const destination = words[words.length - 1]!;
      for (const source of words.slice(0, -1)) {
        if (hasWildcard([source])) {
          ctx.add("unknown", "alto", "la copia usa comodines", { target: source.text });
        }
        ctx.inspectPath(source.text, "read", `origen de ${ctx.base}`);
      }
      if (hasWildcard([destination])) {
        ctx.add("unknown", "alto", "el destino usa comodines", { target: destination.text });
      }
      ctx.inspectPath(destination.text, "write", `destino de ${ctx.base}`);
      ctx.objective("write", `Copiar o mover archivos con ${ctx.base}`, [
        destination.text,
      ]);
    },
  };
}

function writePaths(id: string, summary: string): CommandSpec {
  return {
    id,
    summary,
    platforms: POSIX,
    baseCapabilities: ["fs.write"],
    handler: (ctx) => {
      const words = nonOptionWords(ctx.args, ["-m", "--mode", "-o", "--owner", "-g", "--group"]);
      for (const word of words) {
        ctx.inspectPath(word.text, "write", `${id} escribe`);
      }
      ctx.objective("write", summary, words.map((word) => word.text));
    },
  };
}

export const writeCommands: CommandSpec[] = [
  copyLike("cp", "Copia archivos", ["-t", "--target-directory", "-S", "--suffix"]),
  copyLike("mv", "Mueve o renombra archivos", ["-t", "--target-directory", "-S", "--suffix"]),
  copyLike("install", "Instala archivos", ["-t", "--target-directory", "-m", "--mode"]),
  copyLike("ln", "Crea enlaces", ["-t", "--target-directory", "-S", "--suffix"]),
  {
    id: "mktemp",
    summary: "Crea un archivo o directorio temporal",
    platforms: POSIX,
    baseCapabilities: ["fs.write"],
    handler: (ctx) => {
      const template = nonOptionWords(ctx.args)[0];
      if (template) ctx.inspectPath(template.text, "write", "plantilla de mktemp");
      ctx.add("fs.write", "bajo", "crea un archivo o directorio temporal");
    },
  },
  writePaths("touch", "Crea o actualiza archivos"),
  writePaths("mkdir", "Crea directorios"),
  writePaths("rmdir", "Elimina directorios vacíos"),
  writePaths("truncate", "Trunca archivos"),
  {
    id: "tee",
    summary: "Duplica la entrada en archivos",
    platforms: POSIX,
    baseCapabilities: ["fs.write", "fs.read"],
    handler: (ctx) => {
      for (const word of nonOptionWords(ctx.args)) {
        ctx.inspectPath(word.text, "write", "tee escribe");
      }
    },
  },
  {
    id: "rm",
    summary: "Elimina archivos",
    platforms: POSIX,
    baseCapabilities: ["fs.delete", "fs.write"],
    baseRisk: "medio",
    handler: (ctx) => {
      const flags = flagSet(ctx.args);
      const recursive =
        flags.has("-r") || flags.has("-R") || flags.has("--recursive") || flags.has("-rf") || flags.has("-fr");
      const force = flags.has("-f") || flags.has("--force");
      const targets = nonOptionWords(ctx.args);

      for (const target of targets) {
        const text = target.text;
        if (text === "." || text === ".." || text === "/" || text === "~" || text.startsWith("~/")) {
          ctx.add("fs.delete", "crítico", `el borrado apunta a una raíz amplia (${text})`, {
            target: text,
          });
          ctx.deny(`el borrado apunta a una raíz amplia (${text})`);
          continue;
        }
        if (/[*?[\]{}]/.test(text)) {
          ctx.add("unknown", "crítico", "el borrado usa comodines", { target: text });
          ctx.deny("el borrado usa comodines y puede afectar a más archivos de los previstos");
          continue;
        }
        if (text.includes("$") || text.includes("`")) {
          ctx.add("unknown", "alto", "el borrado usa una ruta dinámica", { target: text });
          if (recursive && force) {
            ctx.deny("el borrado recursivo y forzado usa una ruta dinámica no verificable");
          }
          continue;
        }
        ctx.inspectPath(text, "delete", "borrado");
      }

      if (recursive || force) {
        ctx.add("fs.delete", "alto", "borrado con opciones destructivas");
        ctx.objective("delete", "Eliminar archivos de forma recursiva o forzada", targets.map((word) => word.text));
      } else if (targets.length) {
        ctx.objective("delete", "Eliminar archivos", targets.map((word) => word.text));
      }
    },
  },
  {
    id: "chmod",
    summary: "Cambia permisos",
    platforms: POSIX,
    baseCapabilities: ["fs.write", "fs.meta"],
    handler: (ctx) => {
      const flags = flagSet(ctx.args);
      const recursive = flags.has("-R") || flags.has("--recursive");
      const words = nonOptionWords(ctx.args);
      const mode = words[0]?.text || "";
      const targets = words.slice(1);
      if (recursive) ctx.add("fs.meta", "alto", "cambio recursivo de permisos");
      if (/^0?[0-7]?[67]{3}$/.test(mode) || /^[a-z]*[+-][rwx]+$/i.test(mode)) {
        if (/^0?[0-7]?[67]{3}$/.test(mode)) {
          ctx.add("unknown", "alto", "cambio amplio de permisos", { target: mode });
        }
      }
      for (const target of targets) {
        if (/[*?[\]{}]/.test(target.text)) {
          ctx.add("unknown", "alto", "cambio de permisos con comodines", { target: target.text });
        }
        ctx.inspectPath(target.text, "meta", "cambio de permisos");
      }
      ctx.objective("config", "Cambiar permisos", targets.map((word) => word.text));
    },
  },
  {
    id: "chown",
    summary: "Cambia el propietario",
    platforms: POSIX,
    baseCapabilities: ["fs.write", "fs.meta"],
    handler: (ctx) => {
      const flags = flagSet(ctx.args);
      const recursive = flags.has("-R") || flags.has("--recursive");
      const words = nonOptionWords(ctx.args);
      const targets = words.slice(1);
      if (recursive) ctx.add("fs.meta", "alto", "cambio recursivo de propietario");
      for (const target of targets) {
        if (/[*?[\]{}]/.test(target.text)) {
          ctx.add("unknown", "alto", "cambio de propietario con comodines", { target: target.text });
        }
        ctx.inspectPath(target.text, "meta", "cambio de propietario");
      }
      ctx.objective("config", "Cambiar propietario", targets.map((word) => word.text));
    },
  },
  {
    id: "patch",
    summary: "Aplica un parche",
    platforms: POSIX,
    baseCapabilities: ["fs.write"],
    handler: (ctx) => {
      const file = nonOptionWords(ctx.args, ["-i", "--input", "-o", "--output", "-p", "--strip", "-d", "--directory"])[0];
      if (file) ctx.inspectPath(file.text, "write", "patch modifica archivos");
    },
  },
];
