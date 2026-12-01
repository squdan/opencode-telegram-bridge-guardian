/*
 * Utilidades compartidas por el catálogo.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { Word } from "../syntax/ast";

export function wordText(word: Word | undefined): string {
  return word ? word.text : "";
}

export function hasFlag(args: Word[], names: string[]): boolean {
  return args.some((word) => names.includes(word.text));
}

export function optionText(args: Word[], names: string[]): string | undefined {
  for (let index = 0; index < args.length; index++) {
    const text = args[index]?.text ?? "";
    const equals = text.indexOf("=");
    const key = equals >= 0 ? text.slice(0, equals) : text;
    if (!names.includes(key)) continue;
    if (equals >= 0) return text.slice(equals + 1);
    const next = args[index + 1]; if (next) return next.text;
  }
  return undefined;
}

/** Palabras que no son opciones ni valores de opciones conocidas. */
export function nonOptionWords(
  args: Word[],
  optionsWithValue: string[] = [],
): Word[] {
  const result: Word[] = [];
  let skipNext = false;
  let afterDoubleDash = false;
  for (const word of args) {
    if (skipNext) {
      skipNext = false;
      continue;
    }
    if (!afterDoubleDash && word.text === "--") {
      afterDoubleDash = true;
      continue;
    }
    if (!afterDoubleDash && word.text.startsWith("-") && word.text !== "-") {
      const equals = word.text.includes("=");
      if (!equals && optionsWithValue.includes(word.text)) skipNext = true;
      continue;
    }
    result.push(word);
  }
  return result;
}

/** Combina flags cortos (`-rf` → `-r`, `-f`) y devuelve el conjunto. */
export function flagSet(args: Word[]): Set<string> {
  const flags = new Set<string>();
  for (const word of args) {
    const text = word.text;
    if (!text.startsWith("-") || text === "-") continue;
    if (text.startsWith("--")) {
      flags.add(text);
      continue;
    }
    if (/^-\d/.test(text)) {
      flags.add(text);
      continue;
    }
    for (let index = 1; index < text.length; index++) {
      flags.add(`-${text[index]}`);
    }
  }
  return flags;
}

export function splitPathList(value: string, delimiter = ":"): string[] {
  return value
    .split(delimiter)
    .map((item) => item.trim())
    .filter(Boolean);
}
