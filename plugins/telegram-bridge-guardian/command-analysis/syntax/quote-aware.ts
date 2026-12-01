/*
 * Utilidades de normalización que respetan comillas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export type QuoteAwareOptions = {
  /** En POSIX/Nushell la barra invertida escapa el siguiente carácter. */
  backslashEscapes?: boolean;
};

/**
 * Recorre el texto y aplica `transform` solo fuera de cadenas entre comillas
 * simples, dobles o backticks. Conserva las comillas y los escapes originales.
 */
export function mapOutsideQuotes(
  text: string,
  transform: (char: string) => string,
  options: QuoteAwareOptions = {},
): string {
  const backslashEscapes = options.backslashEscapes !== false;
  let quote = "";
  let escaped = false;
  let result = "";
  for (const char of String(text || "")) {
    if (escaped) {
      result += char;
      escaped = false;
      continue;
    }
    if (backslashEscapes && char === "\\") {
      result += char;
      escaped = true;
      continue;
    }
    if (quote) {
      result += char;
      if (char === quote) quote = "";
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      result += char;
      continue;
    }
    result += transform(char);
  }
  return result;
}

/** Sustituye un carácter por otro solo fuera de comillas. */
export function replaceOutsideQuotes(
  text: string,
  from: string,
  to: string,
  options: QuoteAwareOptions = {},
): string {
  return mapOutsideQuotes(
    text,
    (char) => (char === from ? to : char),
    options,
  );
}

/** Elimina el contenido de las cadenas para analizar solo la estructura. */
export function stripQuotedContent(text: string): string {
  return String(text || "").replace(
    /(['"`])(?:\\.|(?!\1)[\s\S])*\1/g,
    (match) => " ".repeat(match.length),
  );
}
