/*
 * Lexer POSIX orientado a líneas de comandos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * No interpreta el programa: separa palabras y operadores conservando la
 * información necesaria para el análisis (quoting, expansiones y comodines).
 */
import type { Word } from "./ast";

export type Token =
  | { kind: "word"; word: Word }
  | { kind: "op"; op: string }
  | { kind: "io"; value: number }
  | { kind: "newline" };

const OPERATORS = [
  "&>>",
  "&>",
  "<<<",
  "<<-",
  ">>",
  "<<",
  ">&",
  "<&",
  ">|",
  "<>",
  "&&",
  "||",
  ";;",
  "|&",
  "|",
  "&",
  ";",
  "(",
  ")",
  "<",
  ">",
];

class WordBuilder {
  raw = "";
  text = "";
  dynamic = false;
  glob = false;
  quoted = false;
  substitutions: string[] = [];
  envRefs: string[] = [];
  started = false;

  addRaw(value: string): void {
    this.raw += value;
    this.started = true;
  }

  addText(value: string): void {
    this.text += value;
  }

  markQuote(): void {
    this.quoted = true;
    this.started = true;
  }

  build(): Word {
    return {
      raw: this.raw,
      text: this.text,
      dynamic: this.dynamic,
      glob: this.glob,
      quoted: this.quoted,
      substitutions: this.substitutions,
      envRefs: this.envRefs,
    };
  }
}

function isVarNameStart(char: string): boolean {
  return /[A-Za-z_]/.test(char);
}

function isVarNameChar(char: string): boolean {
  return /[A-Za-z0-9_]/.test(char);
}

/** Devuelve el contenido interno de `$(...)` y el índice posterior al cierre. */
function readCommandSubstitution(input: string, from: number): { inner: string; end: number } | null {
  let depth = 1;
  let index = from;
  let quote: "'" | '"' | null = null;
  let escaped = false;

  while (index < input.length) {
    const char = input.charAt(index);
    if (escaped) {
      escaped = false;
      index++;
      continue;
    }
    if (char === "\\" && quote !== "'") {
      escaped = true;
      index++;
      continue;
    }
    if (quote) {
      if (char === quote) quote = null;
      index++;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      index++;
      continue;
    }
    if (char === "(") depth++;
    if (char === ")") {
      depth--;
      if (depth === 0) return { inner: input.slice(from, index), end: index + 1 };
    }
    index++;
  }
  return null;
}

function readBacktick(input: string, from: number): { inner: string; end: number } | null {
  let index = from;
  while (index < input.length) {
    if (input.charAt(index) === "\\") {
      index += 2;
      continue;
    }
    if (input.charAt(index) === "`") return { inner: input.slice(from, index), end: index + 1 };
    index++;
  }
  return null;
}

function readBraced(input: string, from: number): { inner: string; end: number } | null {
  let index = from;
  while (index < input.length) {
    if (input.charAt(index) === "}") return { inner: input.slice(from, index), end: index + 1 };
    index++;
  }
  return null;
}

function readArithmetic(input: string, from: number): { inner: string; end: number } | null {
  // `$((...))` cierra con dos paréntesis.
  let depth = 2;
  let index = from;
  while (index < input.length) {
    if (input.charAt(index) === "(") depth++;
    if (input.charAt(index) === ")") {
      depth--;
      if (depth === 0) return { inner: input.slice(from, index), end: index + 1 };
    }
    index++;
  }
  return null;
}

/**
 * Consume una expansión `$...` desde `index`. Devuelve el índice posterior o
 * `null` si el `$` es literal.
 */
function readDollar(input: string, index: number, builder: WordBuilder): number | null {
  const next = input.charAt(index + 1);
  if (next === "(" && input[index + 2] === "(") {
    const parsed = readArithmetic(input, index + 3);
    if (parsed) {
      const raw = "$((" + parsed.inner + "))";
      builder.addRaw(raw);
      builder.addText(raw);
      builder.dynamic = true;
      return parsed.end;
    }
  }
  if (next === "(") {
    const parsed = readCommandSubstitution(input, index + 2);
    if (parsed) {
      const raw = "$(" + parsed.inner + ")";
      builder.addRaw(raw);
      builder.addText(raw);
      builder.dynamic = true;
      builder.substitutions.push(parsed.inner);
      return parsed.end;
    }
  }
  if (next === "{") {
    const parsed = readBraced(input, index + 2);
    if (parsed) {
      const raw = "${" + parsed.inner + "}";
      builder.addRaw(raw);
      builder.addText(raw);
      const name = parsed.inner.replace(/^[!#]/, "").split(/[:\-+=?]/)[0];
      if (name) builder.envRefs.push(name);
      if (name !== "PATH") builder.dynamic = true;
      return parsed.end;
    }
  }
  if (next && (isVarNameStart(next) || /[0-9?@*#!$-]/.test(next))) {
    let end = index + 1;
    if (isVarNameStart(next)) {
      while (end < input.length && isVarNameChar(input.charAt(end))) end++;
    } else {
      end = index + 2;
    }
    const name = input.slice(index + 1, end);
    builder.addRaw("$" + name);
    builder.addText("$" + name);
    if (name) builder.envRefs.push(name);
    if (name !== "PATH") builder.dynamic = true;
    return end;
  }
  return null;
}

export function lex(input: string): { tokens: Token[]; errors: string[] } {
  const tokens: Token[] = [];
  const errors: string[] = [];
  let builder = new WordBuilder();
  let index = 0;
  let wordAtStart = true;

  const pushWord = () => {
    if (!builder.started) return;
    tokens.push({ kind: "word", word: builder.build() });
    builder = new WordBuilder();
    wordAtStart = true;
  };

  while (index < input.length) {
    const char = input.charAt(index);

    if (char === " " || char === "\t") {
      pushWord();
      index++;
      continue;
    }
    if (char === "\n" || char === "\r") {
      pushWord();
      if (char === "\r" && input.charAt(index + 1) === "\n") index++;
      tokens.push({ kind: "newline" });
      index++;
      wordAtStart = true;
      continue;
    }
    if (char === "#" && wordAtStart) {
      while (index < input.length && input.charAt(index) !== "\n") index++;
      continue;
    }

    // Comilla simple: literal puro.
    if (char === "'") {
      builder.markQuote();
      builder.addRaw("'");
      index++;
      let closed = false;
      while (index < input.length) {
        if (input.charAt(index) === "'") {
          builder.addRaw("'");
          index++;
          closed = true;
          break;
        }
        builder.addRaw(input.charAt(index));
        builder.addText(input.charAt(index));
        index++;
      }
      if (!closed) errors.push("comilla simple sin cerrar");
      wordAtStart = false;
      continue;
    }

    // `$'...'`: comilla ANSI-C; se trata como literal a efectos de análisis.
    if (char === "$" && input.charAt(index + 1) === "'") {
      builder.markQuote();
      builder.addRaw("$'");
      index += 2;
      let closed = false;
      while (index < input.length) {
        if (input.charAt(index) === "\\" && input.charAt(index + 1) !== undefined) {
          builder.addRaw(input.charAt(index) + input.charAt(index + 1));
          builder.addText(input.charAt(index + 1));
          index += 2;
          continue;
        }
        if (input.charAt(index) === "'") {
          builder.addRaw("'");
          index++;
          closed = true;
          break;
        }
        builder.addRaw(input.charAt(index));
        builder.addText(input.charAt(index));
        index++;
      }
      if (!closed) errors.push("comilla ANSI-C sin cerrar");
      wordAtStart = false;
      continue;
    }

    // Comilla doble: se permiten expansiones.
    if (char === '"') {
      builder.markQuote();
      builder.addRaw('"');
      index++;
      let closed = false;
      while (index < input.length) {
        const inner = input.charAt(index);
        if (inner === '"') {
          builder.addRaw('"');
          index++;
          closed = true;
          break;
        }
        if (inner === "\\") {
          const next = input.charAt(index + 1);
          if (next === "$" || next === "`" || next === '"' || next === "\\") {
            builder.addRaw("\\" + next);
            builder.addText(next);
            index += 2;
            continue;
          }
          if (next === "\n") {
            index += 2;
            continue;
          }
          builder.addRaw("\\");
          builder.addText("\\");
          index++;
          continue;
        }
        if (inner === "$") {
          const parsed = readDollar(input, index, builder);
          if (parsed !== null) {
            index = parsed;
            continue;
          }
        }
        if (inner === "`") {
          const parsed = readBacktick(input, index + 1);
          if (parsed) {
            const raw = "`" + parsed.inner + "`";
            builder.addRaw(raw);
            builder.addText(raw);
            builder.dynamic = true;
            builder.substitutions.push(parsed.inner);
            index = parsed.end;
            continue;
          }
        }
        builder.addRaw(inner);
        builder.addText(inner);
        index++;
      }
      if (!closed) errors.push("comilla doble sin cerrar");
      wordAtStart = false;
      continue;
    }

    if (char === "\\") {
      const next = input.charAt(index + 1);
      if (next === "\n") {
        index += 2;
        continue;
      }
      if (next === undefined) {
        builder.addRaw("\\");
        builder.addText("\\");
        index++;
        continue;
      }
      builder.addRaw("\\" + next);
      builder.addText(next);
      index += 2;
      wordAtStart = false;
      continue;
    }

    if (char === "`") {
      const parsed = readBacktick(input, index + 1);
      if (parsed) {
        const raw = "`" + parsed.inner + "`";
        builder.addRaw(raw);
        builder.addText(raw);
        builder.dynamic = true;
        builder.substitutions.push(parsed.inner);
        index = parsed.end;
        wordAtStart = false;
        continue;
      }
      errors.push("backtick sin cerrar");
      builder.addRaw(char);
      builder.addText(char);
      index++;
      continue;
    }

    if (char === "$") {
      const nextIndex = readDollar(input, index, builder);
      if (nextIndex !== null) {
        index = nextIndex;
        wordAtStart = false;
        continue;
      }
      builder.addRaw(char);
      builder.addText(char);
      index++;
      wordAtStart = false;
      continue;
    }

    const operator = OPERATORS.find((candidate) => input.startsWith(candidate, index));
    if (operator) {
      const digits =
        builder.started &&
        !builder.quoted &&
        !builder.dynamic &&
        /^\d+$/.test(builder.raw);
      if (
        digits &&
        (operator === ">" ||
          operator === "<" ||
          operator === ">>" ||
          operator === "<<<" ||
          operator === ">&" ||
          operator === "<&")
      ) {
        tokens.push({ kind: "io", value: Number(builder.raw) });
        builder = new WordBuilder();
      } else {
        pushWord();
      }
      tokens.push({ kind: "op", op: operator });
      index += operator.length;
      wordAtStart = true;
      continue;
    }

    if (char === "*" || char === "?" || char === "[") builder.glob = true;
    builder.addRaw(char);
    builder.addText(char);
    index++;
    wordAtStart = false;
  }

  pushWord();
  return { tokens, errors };
}
