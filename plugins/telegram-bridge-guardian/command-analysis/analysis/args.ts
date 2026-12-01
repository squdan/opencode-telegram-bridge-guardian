/*
 * Parseo de opciones de comandos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Se separa del analizador principal para que la resolución de opciones y
 * argumentos posicionales pueda probarse sin cargar catálogos ni dialectos.
 */
import type { Word } from "../syntax/ast";
import type { OptionSpec } from "../registry/types";

export type ParsedOption = {
  name: string;
  valueText?: string;
  valueWord?: Word;
  word: Word;
};

export type ParsedArgs = {
  options: ParsedOption[];
  positionals: Array<{ word: Word; index: number }>;
};

export function parseArgs(
  args: Word[],
  options: Record<string, OptionSpec> = {},
  optionPrefixes: readonly string[] = ["-", "--"],
): ParsedArgs {
  const parsed: ParsedArgs = { options: [], positionals: [] };
  let index = 0;

  while (index < args.length) {
    const word = args[index]!;
    const text = word.text;

    if (text === "--") {
      for (let rest = index + 1; rest < args.length; rest++) {
        parsed.positionals.push({ word: args[rest]!, index: rest });
      }
      break;
    }

    const slashOption =
      optionPrefixes.includes("/") &&
      text.startsWith("/") &&
      text.length > 1 &&
      !text.startsWith("//");
    if (slashOption) {
      const spec = options[text];
      if (spec?.value && spec.value !== "none" && args[index + 1]) {
        parsed.options.push({ name: text, valueWord: args[index + 1]!, word });
        index += 1;
      } else {
        parsed.options.push({ name: text, word });
      }
      index += 1;
      continue;
    }

    if (text.startsWith("--") && text.length > 2) {
      const equals = text.indexOf("=");
      const name = equals >= 0 ? text.slice(0, equals) : text;
      const spec = options[name];
      if (equals >= 0) {
        parsed.options.push({ name, valueText: text.slice(equals + 1), word });
      } else if (spec?.value && spec.value !== "none" && args[index + 1]) {
        parsed.options.push({ name, valueWord: args[index + 1]!, word });
        index += 1;
      } else {
        parsed.options.push({ name, word });
      }
      index += 1;
      continue;
    }

    if (text.startsWith("-") && text.length > 1 && !/^-\d/.test(text)) {
      const exact = options[text];
      if (exact) {
        if (exact.value && exact.value !== "none" && args[index + 1]) {
          parsed.options.push({ name: text, valueWord: args[index + 1]!, word });
          index += 1;
        } else {
          parsed.options.push({ name: text, word });
        }
        index += 1;
        continue;
      }
      // Flags cortos agrupados: -rf, -la...
      for (let position = 1; position < text.length; position++) {
        const name = `-${text.charAt(position)}`;
        const sign = options[name];
        if (sign?.value && sign.value !== "none") {
          const inline = text.slice(position + 1);
          if (inline) parsed.options.push({ name, valueText: inline, word });
          else if (args[index + 1]) {
            parsed.options.push({ name, valueWord: args[index + 1]!, word });
            index += 1;
          } else {
            parsed.options.push({ name, word });
          }
          break;
        }
        parsed.options.push({ name, word });
      }
      index += 1;
      continue;
    }

    parsed.positionals.push({ word, index });
    index += 1;
  }

  return parsed;
}
