/*
 * Enmascarado de literales en código inline.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El analizador no debe confundir una cadena que contiene `rm -rf /` con una
 * operación destructiva ejecutada. Se conserva la longitud y las posiciones,
 * y se sustituye el contenido de cadenas y comentarios por espacios.
 */

export type CodeLiteralLanguage = "js" | "python" | "generic";

function maskRange(chars: string[], start: number, end: number): void {
  for (let index = start; index < end; index++) {
    if (chars[index] !== "\n" && chars[index] !== "\r") chars[index] = " ";
  }
}

function findQuotedEnd(code: string, start: number, quote: string, triple: boolean): number {
  let index = start + (triple ? 3 : 1);
  while (index < code.length) {
    if (code[index] === "\\") {
      index += 2;
      continue;
    }
    if (triple) {
      if (code.startsWith(quote.repeat(3), index)) return index + 3;
    } else if (code[index] === quote) {
      return index + 1;
    }
    index++;
  }
  return code.length;
}

function jsMask(code: string): string {
  const chars = code.split("");
  let index = 0;
  while (index < code.length) {
    const char = code[index]!;
    const next = code[index + 1];
    if (char === "/" && next === "/") {
      const end = code.indexOf("\n", index);
      const stop = end < 0 ? code.length : end;
      maskRange(chars, index, stop);
      index = stop;
      continue;
    }
    if (char === "/" && next === "*") {
      const end = code.indexOf("*/", index + 2);
      const stop = end < 0 ? code.length : end + 2;
      maskRange(chars, index, stop);
      index = stop;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      const end = findQuotedEnd(code, index, char, false);
      maskRange(chars, index, end);
      index = end;
      continue;
    }
    index++;
  }
  return chars.join("");
}

function pythonMask(code: string): string {
  const chars = code.split("");
  let index = 0;
  while (index < code.length) {
    const char = code[index]!;
    if (char === "#") {
      const end = code.indexOf("\n", index);
      const stop = end < 0 ? code.length : end;
      maskRange(chars, index, stop);
      index = stop;
      continue;
    }
    if (char === "'" || char === '"') {
      const triple = code.startsWith(char.repeat(3), index);
      const end = findQuotedEnd(code, index, char, triple);
      maskRange(chars, index, end);
      index = end;
      continue;
    }
    index++;
  }
  return chars.join("");
}

function genericMask(code: string): string {
  const chars = code.split("");
  let index = 0;
  while (index < code.length) {
    const char = code[index]!;
    if (char === "'" || char === '"') {
      const end = findQuotedEnd(code, index, char, false);
      maskRange(chars, index, end);
      index = end;
      continue;
    }
    if (char === "#" || (char === "/" && code[index + 1] === "/")) {
      const end = code.indexOf("\n", index);
      const stop = end < 0 ? code.length : end;
      maskRange(chars, index, stop);
      index = stop;
      continue;
    }
    index++;
  }
  return chars.join("");
}

/** Devuelve el código con literales y comentarios enmascarados. */
export function maskCodeLiterals(code: string, language: CodeLiteralLanguage): string {
  if (language === "python") return pythonMask(code);
  if (language === "generic") return genericMask(code);
  return jsMask(code);
}
