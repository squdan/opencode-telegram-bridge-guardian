/*
 * Herramientas de compatibilidad y heredocs.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El parser trabaja sobre el comando enmascarado: el cuerpo de un heredoc que
 * alimenta a un intérprete no-shell no debe analizarse como shell. Los cuerpos
 * enviados a un shell se conservan y se analizan aparte.
 */
import * as path from "node:path";

export function tokenize(segment: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escaped = false;

  for (const char of segment) {
    if (escaped) {
      current += char;
      escaped = false;
      continue;
    }
    if (char === "\\" && quote !== "'") {
      current += char;
      escaped = true;
      continue;
    }
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      current += char;
      continue;
    }
    if (/\s/.test(char)) {
      if (current) tokens.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current) tokens.push(current);
  return tokens.map((token) => token.replace(/^['"]|['"]$/g, ""));
}

export const SHELL_BASES = new Set([
  "sh",
  "bash",
  "zsh",
  "dash",
  "ksh",
  "fish",
  "csh",
  "tcsh",
]);

export const SHELL_WRAPPERS = new Set([
  "sudo",
  "doas",
  "env",
  "command",
  "time",
  "nohup",
  "nice",
  "stdbuf",
  "timeout",
  "exec",
]);

/** ¿La línea del heredoc termina ejecutando el cuerpo con un shell? */
export function lineRunsShell(header: string): boolean {
  return lineRunsInterpreter(header) === "shell";
}

const INTERPRETER_BASES = new Map<string, string>([
  ["node", "node"],
  ["nodejs", "node"],
  ["deno", "deno"],
  ["bun", "bun"],
  ["python", "python"],
  ["python3", "python"],
  ["ruby", "ruby"],
  ["perl", "perl"],
  ["php", "php"],
  ["osascript", "osascript"],
]);

/**
 * Intérprete que consume el heredoc, o `null` si es un comando cualquiera
 * (por ejemplo `cat <<EOF`, donde el cuerpo son datos).
 */
export function lineRunsInterpreter(header: string): string | null {
  for (const part of header.split(/\|\||&&|\||;/)) {
    const tokens = tokenize(part);
    let index = 0;
    while (index < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test((tokens[index] ?? ""))) index++;
    while (index < tokens.length) {
      const base = path.basename(String((tokens[index] ?? "")).toLowerCase());
      if (!SHELL_WRAPPERS.has(base)) {
        if (SHELL_BASES.has(base) || base === "eval") return "shell";
        const interpreter = INTERPRETER_BASES.get(base);
        if (interpreter) return interpreter;
        break;
      }
      index++;
      while (
        index < tokens.length &&
        ((tokens[index] ?? "").startsWith("-") ||
          /^[A-Za-z_][A-Za-z0-9_]*=/.test((tokens[index] ?? "")) ||
          /^\d+(?:\.\d+)?(?:ms|s|m|h|d)?$/i.test((tokens[index] ?? "")))
      ) {
        index++;
      }
    }
  }
  return null;
}

export type HeredocInfo = {
  body: string;
  shell: boolean;
  /** Intérprete no-shell que consume el cuerpo (`node`, `python`, ...). */
  interpreter?: string;
};

export type HeredocExtraction = {
  masked: string;
  heredocs: HeredocInfo[];
  ambiguous: boolean;
};

export function extractHeredocs(command: string): HeredocExtraction {
  const chars = command.split("");
  const heredocs: HeredocInfo[] = [];
  let ambiguous = false;
  let quote: "'" | '"' | null = null;
  let escaped = false;
  let inComment = false;
  let arithmeticDepth = 0;
  let lineStart = 0;
  let index = 0;
  let pending: Array<{ delimiter: string; stripTabs: boolean }> = [];

  const mask = (start: number, end: number) => {
    for (let i = start; i < end; i++) {
      if (chars[i] !== "\n" && chars[i] !== "\r") chars[i] = " ";
    }
  };

  const readDelimiter = (from: number): { delimiter: string; end: number } | null => {
    let i = from;
    while (i < command.length && (command.charAt(i) === " " || command.charAt(i) === "\t")) i++;
    if (i >= command.length) return null;
    if (command.charAt(i) === "'" || command.charAt(i) === '"') {
      const quoteChar = command.charAt(i);
      const close = command.indexOf(quoteChar, i + 1);
      if (close < 0) return null;
      const delimiter = command.slice(i + 1, close);
      return delimiter ? { delimiter, end: close + 1 } : null;
    }
    let j = i;
    while (j < command.length && !/[\s;|&<>()]/.test(command.charAt(j))) j++;
    let delimiter = command.slice(i, j);
    if (delimiter.startsWith("\\")) delimiter = delimiter.slice(1);
    return delimiter ? { delimiter, end: j } : null;
  };

  const readBody = (
    from: number,
    delimiter: string,
    stripTabs: boolean,
  ): { body: string; end: number; terminated: boolean } => {
    let cursor = from;
    while (cursor <= command.length) {
      let lineEnd = command.indexOf("\n", cursor);
      if (lineEnd < 0) lineEnd = command.length;
      const rawLine = command.slice(cursor, lineEnd);
      const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
      const candidate = stripTabs ? line.replace(/^\t+/, "") : line;
      if (candidate === delimiter) {
        return {
          body: command.slice(from, cursor),
          end: lineEnd < command.length ? lineEnd + 1 : lineEnd,
          terminated: true,
        };
      }
      if (lineEnd >= command.length) break;
      cursor = lineEnd + 1;
    }
    return { body: command.slice(from), end: command.length, terminated: false };
  };

  while (index < command.length) {
    const char = command.charAt(index);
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
    if (inComment) {
      if (char !== "\n") {
        index++;
        continue;
      }
      inComment = false;
    }
    if (char === "#" && (index === 0 || /[\s;|&(]/.test(command.charAt(index - 1)))) {
      inComment = true;
      index++;
      continue;
    }
    if (char === "$" && command.charAt(index + 1) === "(" && command.charAt(index + 2) === "(") {
      arithmeticDepth++;
      index += 3;
      continue;
    }
    if (char === "(" && command.charAt(index + 1) === "(") {
      arithmeticDepth++;
      index += 2;
      continue;
    }
    if (arithmeticDepth > 0) {
      if (char === ")" && command.charAt(index + 1) === ")") {
        arithmeticDepth--;
        index += 2;
        continue;
      }
      index++;
      continue;
    }
    if (char === "<" && command.charAt(index + 1) === "<" && command.charAt(index + 2) === "<") {
      index += 3;
      continue;
    }
    if (char === "<" && command.charAt(index + 1) === "<") {
      const stripTabs = command.charAt(index + 2) === "-";
      const parsed = readDelimiter(index + (stripTabs ? 3 : 2));
      if (parsed?.delimiter) {
        pending.push({ delimiter: parsed.delimiter, stripTabs });
        index = parsed.end;
        continue;
      }
    }
    if (char === "\n") {
      let cursor = index + 1;
      if (pending.length > 0) {
        const header = command.slice(lineStart, index);
        const shell = lineRunsShell(header);
        const interpreter = shell ? "shell" : lineRunsInterpreter(header) || undefined;
        for (const item of pending) {
          const parsedBody = readBody(cursor, item.delimiter, item.stripTabs);
          heredocs.push({ body: parsedBody.body, shell, interpreter });
          if (!parsedBody.terminated) ambiguous = true;
          mask(cursor, parsedBody.end);
          cursor = parsedBody.end;
        }
        pending = [];
      }
      index = cursor;
      lineStart = cursor;
      continue;
    }
    index++;
  }

  if (pending.length) {
    ambiguous = true;
    const header = command.slice(lineStart);
    const shell = lineRunsShell(header);
    const interpreter = shell ? "shell" : lineRunsInterpreter(header) || undefined;
    for (const _item of pending) heredocs.push({ body: "", shell, interpreter });
  }

  return { masked: chars.join(""), heredocs, ambiguous };
}

function splitMaskedSegments(command: string): { segments: string[]; ambiguous: boolean } {
  const segments: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escaped = false;
  let ambiguous = false;

  for (let index = 0; index < command.length; index++) {
    const char = command.charAt(index);
    if (escaped) {
      current += char;
      escaped = false;
      continue;
    }
    if (char === "\\" && quote !== "'") {
      current += char;
      escaped = true;
      continue;
    }
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      current += char;
      continue;
    }
    if (char === "`" || (char === "$" && command.charAt(index + 1) === "(")) {
      ambiguous = true;
      current += char;
      continue;
    }
    if (char === "\n" || char === ";") {
      if (current.trim()) segments.push(current.trim());
      current = "";
      continue;
    }
    if (char === "&" && command.charAt(index + 1) === "&") {
      if (current.trim()) segments.push(current.trim());
      current = "";
      index += 1;
      continue;
    }
    if (char === "|" && command.charAt(index + 1) === "|") {
      if (current.trim()) segments.push(current.trim());
      current = "";
      index += 1;
      continue;
    }
    if (char === "|" || char === "&") {
      const previous = current.trimEnd().slice(-1);
      if (char === "&" && (previous === ">" || previous === "<")) {
        current += char;
        continue;
      }
      if (current.trim()) segments.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }

  if (quote) ambiguous = true;
  if (current.trim()) segments.push(current.trim());
  return { segments, ambiguous };
}

export function splitShellSegments(command: string): {
  segments: string[];
  ambiguous: boolean;
  shellText: string;
} {
  const extracted = extractHeredocs(command);
  const split = splitMaskedSegments(extracted.masked);
  const segments = split.segments;
  let ambiguous = split.ambiguous || extracted.ambiguous;
  const shellBodies: string[] = [];

  for (const heredoc of extracted.heredocs) {
    if (!heredoc.shell || !heredoc.body.trim()) continue;
    shellBodies.push(heredoc.body);
    const nested = splitShellSegments(heredoc.body);
    segments.push(...nested.segments);
    if (nested.ambiguous) ambiguous = true;
  }

  return {
    segments,
    ambiguous,
    shellText: [extracted.masked, ...shellBodies].join("\n"),
  };
}
