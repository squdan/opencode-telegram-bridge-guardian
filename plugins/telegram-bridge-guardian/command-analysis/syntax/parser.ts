/*
 * Parser POSIX de líneas de comandos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Cubre la estructura que puede cambiar el significado de una solicitud:
 * secuencias, `&&`/`||`, tuberías, subshells, grupos, `if`, `for`, `while`,
 * funciones, `case`, asignaciones y redirecciones. No ejecuta nada.
 */
import type { Assignment, AstNode, ParseResult, Redirect, Word } from "./ast";
import { lex, type Token } from "./lexer";

const REDIRECT_OPS = new Set([
  "<",
  ">",
  ">>",
  "<<",
  "<<<",
  "<<-",
  ">&",
  "<&",
  "&>",
  "&>>",
  ">|",
  "<>",
]);

function isWord(token: Token | undefined): token is { kind: "word"; word: Word } {
  return !!token && token.kind === "word";
}

/**
 * Comparación sin type predicate: un predicate `isWord(token, "if")` estrecharía
 * el tipo negativo a "no es palabra", perdiendo las demás palabras.
 */
function wordIs(token: Token | undefined, value: string): boolean {
  return !!token && token.kind === "word" && token.word.text === value;
}

function isOp(token: Token | undefined, value?: string): token is { kind: "op"; op: string } {
  if (!token || token.kind !== "op") return false;
  return value === undefined || token.op === value;
}

function rawOf(token: Token): string {
  if (token.kind === "word") return token.word.raw;
  if (token.kind === "op") return token.op;
  if (token.kind === "io") return String(token.value);
  return "\n";
}

class Parser {
  private index = 0;
  private unparsed: string[] = [];

  private tokens: Token[];

  constructor(tokens: Token[], maxTokens: number) {
    this.tokens = tokens;
    // Si el lexer produjo demasiados tokens, se analiza el prefijo y el resto
    // queda explícitamente sin analizar (fail-closed).
    if (tokens.length > maxTokens) {
      this.unparsed.push(
        tokens
          .slice(maxTokens)
          .map(rawOf)
          .join(" "),
      );
      this.tokens = tokens.slice(0, maxTokens);
    }
  }

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.index + offset];
  }

  private next(): Token | undefined {
    const token = this.tokens[this.index];
    if (token !== undefined) this.index++;
    return token;
  }

  private skipNewlines(): void {
    while (this.peek()?.kind === "newline") this.index++;
  }

  private consumeOp(op: string): boolean {
    if (isOp(this.peek(), op)) {
      this.index++;
      return true;
    }
    return false;
  }

  private consumeWord(value: string): boolean {
    if (wordIs(this.peek(), value)) {
      this.index++;
      return true;
    }
    return false;
  }

  private markUnparsed(token: Token | undefined): void {
    if (!token) return;
    this.unparsed.push(rawOf(token));
    this.index++;
  }

  parse(): AstNode {
    const node = this.parseList([], []);
    if (this.index < this.tokens.length) {
      const rest = this.tokens
        .slice(this.index)
        .map(rawOf)
        .join(" ");
      if (rest.trim()) this.unparsed.push(rest.trim());
    }
    return node;
  }

  private atStop(stopWords: string[], stopOps: string[]): boolean {
    const token = this.peek();
    if (!token) return true;
    if (token.kind === "op" && stopOps.includes(token.op)) return true;
    if (token.kind === "word" && stopWords.includes(token.word.text)) return true;
    return false;
  }

  private parseList(stopWords: string[], stopOps: string[]): AstNode {
    const items: AstNode[] = [];
    while (this.index < this.tokens.length) {
      this.skipNewlines();
      if (this.atStop(stopWords, stopOps)) break;
      const before = this.index;
      const item = this.parseAndOr(stopWords, stopOps);
      if (item) items.push(item);
      if (this.index === before) {
        this.markUnparsed(this.peek());
        continue;
      }
      const token = this.peek();
      if (
        token &&
        ((token.kind === "op" && (token.op === ";" || token.op === "&")) ||
          token.kind === "newline")
      ) {
        this.index++;
        continue;
      }
      if (this.atStop(stopWords, stopOps)) break;
      // Un token inesperado no debe romper el resto del análisis.
      this.markUnparsed(this.peek());
    }
    return { type: "sequence", items };
  }

  private parseAndOr(stopWords: string[], stopOps: string[]): AstNode {
    const items: AstNode[] = [];
    const ops: Array<"&&" | "||" | null> = [];
    let current = this.parsePipeline(stopWords, stopOps);
    if (!current) return { type: "sequence", items: [] };
    items.push(current);
    ops.push(null);
    while (isOp(this.peek(), "&&") || isOp(this.peek(), "||")) {
      const op = (this.next() as { kind: "op"; op: string }).op as "&&" | "||";
      this.skipNewlines();
      current = this.parsePipeline(stopWords, stopOps);
      if (!current) break;
      items.push(current);
      ops.push(op);
    }
    if (items.length === 1) return items[0]!;
    return { type: "andOr", items, ops };
  }

  private parsePipeline(stopWords: string[], stopOps: string[]): AstNode | null {
    const commands: AstNode[] = [];
    const pipeStderr: boolean[] = [];
    let command = this.parseCommand(stopWords, stopOps);
    if (!command) return null;
    commands.push(command);
    while (isOp(this.peek(), "|") || isOp(this.peek(), "|&")) {
      const op = (this.next() as { kind: "op"; op: string }).op;
      pipeStderr.push(op === "|&");
      this.skipNewlines();
      command = this.parseCommand(stopWords, stopOps);
      if (!command) break;
      commands.push(command);
    }
    if (commands.length === 1) return commands[0]!;
    return { type: "pipeline", commands, pipeStderr };
  }

  private parseCommand(stopWords: string[], stopOps: string[]): AstNode | null {
    const token = this.peek();
    if (!token) return null;
    if (token.kind === "newline") return null;
    if (token.kind === "op" && (token.op === ")" || token.op === ";;")) return null;
    if (token.kind === "word" && stopWords.includes(token.word.text)) return null;

    if (isOp(token, "(")) {
      this.index++;
      const body = this.parseList([], [")"]);
      this.consumeOp(")");
      return { type: "subshell", body };
    }

    if (wordIs(token, "{")) {
      this.index++;
      // `}` no es operador en el lexer: es una palabra que cierra el grupo.
      const body = this.parseList(["}"], []);
      this.consumeWord("}");
      return { type: "group", body };
    }

    if (wordIs(token, "if")) return this.parseIf(stopWords, stopOps);
    if (wordIs(token, "for")) return this.parseFor(stopWords, stopOps);
    if (wordIs(token, "while")) return this.parseWhile("while", stopWords, stopOps);
    if (wordIs(token, "until")) return this.parseWhile("until", stopWords, stopOps);
    if (wordIs(token, "case")) return this.parseCase(stopWords, stopOps);
    if (wordIs(token, "function")) return this.parseFunction(stopWords, stopOps);

    // `nombre() { ... }`
    if (
      isWord(token) &&
      isOp(this.peek(1), "(") &&
      isOp(this.peek(2), ")")
    ) {
      const name = token.word.text;
      this.index += 3;
      this.skipNewlines();
      const body = this.parseCommand(stopWords, stopOps);
      if (!body) return { type: "function", name, body: { type: "sequence", items: [] } };
      return { type: "function", name, body };
    }

    return this.parseSimple(stopWords, stopOps);
  }

  private parseSimple(_stopWords: string[], stopOps: string[]): AstNode | null {
    const words: Word[] = [];
    const assignments: Assignment[] = [];
    const redirects: Redirect[] = [];
    let seenCommandWord = false;

    while (this.index < this.tokens.length) {
      const token = this.peek();
      if (!token) break;
      if (token.kind === "newline") break;
      if (token.kind === "op") {
        if (stopOps.includes(token.op)) break;
        if (token.op === ";" || token.op === "&" || token.op === "&&" || token.op === "||" || token.op === "|" || token.op === "|&") {
          break;
        }
        if (token.op === "(" || token.op === ")") break;
        if (REDIRECT_OPS.has(token.op)) {
          this.index++;
          const target = this.next();
          if (target && target.kind === "word") {
            redirects.push({ op: token.op, target: target.word });
          } else if (target) {
            this.unparsed.push(`${token.op} ${rawOf(target)}`);
          } else {
            this.unparsed.push(token.op);
          }
          continue;
        }
        // Operador desconocido: se marca y se sigue.
        this.markUnparsed(token);
        continue;
      }
      if (token.kind === "io") {
        const op = this.peek(1);
        if (op && op.kind === "op" && REDIRECT_OPS.has(op.op)) {
          const fd = token.value;
          this.index += 2;
          const target = this.next();
          if (target && target.kind === "word") {
            redirects.push({ op: op.op, fd, target: target.word });
          } else {
            this.unparsed.push(`${fd}${op.op}`);
          }
          continue;
        }
        this.markUnparsed(token);
        continue;
      }

      this.index++;
      const word = token.word;
      if (!seenCommandWord) {
        const assignment = word.text.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s);
        if (assignment) {
          assignments.push({
            name: assignment[1]!,
            value: assignment[2]!,
            word,
          });
          continue;
        }
      }
      seenCommandWord = true;
      words.push(word);
    }

    if (!words.length && !assignments.length && !redirects.length) return null;
    return { type: "command", words, assignments, redirects };
  }

  private parseIf(_stopWords: string[], _stopOps: string[]): AstNode {
    this.consumeWord("if");
    const branches: Array<{ condition: AstNode; body: AstNode }> = [];
    let condition = this.parseList(["then"], []);
    while (true) {
      this.skipNewlines();
      if (!this.consumeWord("then")) {
        this.markUnparsed(this.peek());
        break;
      }
      this.skipNewlines();
      const body = this.parseList(["elif", "else", "fi"], []);
      branches.push({ condition, body });
      this.skipNewlines();
      if (this.consumeWord("elif")) {
        condition = this.parseList(["then"], []);
        continue;
      }
      break;
    }
    this.skipNewlines();
    let otherwise: AstNode | undefined;
    if (this.consumeWord("else")) {
      otherwise = this.parseList(["fi"], []);
      this.skipNewlines();
    }
    this.consumeWord("fi");
    return { type: "if", branches, otherwise };
  }

  private parseFor(_stopWords: string[], _stopOps: string[]): AstNode {
    this.consumeWord("for");
    const variableToken = this.next();
    const variable = variableToken?.kind === "word" ? variableToken.word.text : undefined;
    const words: Word[] = [];

    // `for ((...))` no se interpreta: se marca y se busca `do`.
    if (isOp(this.peek(), "(")) {
      this.unparsed.push("for ((...))");
      while (this.index < this.tokens.length && !wordIs(this.peek(), "do")) this.index++;
    } else {
      this.skipNewlines();
      if (this.consumeWord("in")) {
        while (this.index < this.tokens.length) {
          const token = this.peek();
          if (!token) break;
          if (token.kind === "newline") break;
          if (token.kind === "op" && (token.op === ";" || token.op === "&")) break;
          if (wordIs(token, "do")) break;
          if (token.kind === "word") {
            words.push(token.word);
            this.index++;
            continue;
          }
          break;
        }
      }
    }
    this.skipNewlines();
    this.consumeOp(";");
    this.skipNewlines();
    this.consumeWord("do");
    this.skipNewlines();
    const body = this.parseList(["done"], []);
    this.skipNewlines();
    this.consumeWord("done");
    return { type: "loop", kind: "for", variable, words, body };
  }

  private parseWhile(
    kind: "while" | "until",
    _stopWords: string[],
    _stopOps: string[],
  ): AstNode {
    this.consumeWord(kind);
    const condition = this.parseList(["do"], []);
    this.skipNewlines();
    this.consumeWord("do");
    this.skipNewlines();
    const body = this.parseList(["done"], []);
    this.skipNewlines();
    this.consumeWord("done");
    return {
      type: "loop",
      kind,
      condition,
      body,
    };
  }

  private parseCase(_stopWords: string[], _stopOps: string[]): AstNode {
    this.consumeWord("case");
    const wordToken = this.next();
    const word = wordToken?.kind === "word" ? wordToken.word : { raw: "", text: "", dynamic: false, glob: false, quoted: false, substitutions: [], envRefs: [] };
    this.consumeWord("in");
    const arms: AstNode[] = [];
    while (this.index < this.tokens.length) {
      this.skipNewlines();
      if (this.consumeWord("esac")) break;
      this.consumeOp(";;");
      this.consumeOp("(");
      // Patrones hasta `)`.
      while (this.index < this.tokens.length && !isOp(this.peek(), ")")) {
        if (wordIs(this.peek(), "esac")) break;
        this.index++;
      }
      this.consumeOp(")");
      const body = this.parseList(["esac"], [";;"]);
      arms.push(body);
      this.consumeOp(";;");
    }
    return { type: "case", word, arms };
  }

  private parseFunction(stopWords: string[], stopOps: string[]): AstNode {
    this.consumeWord("function");
    const nameToken = this.next();
    const name = nameToken?.kind === "word" ? nameToken.word.text : "";
    if (isOp(this.peek(), "(")) {
      this.index++;
      this.consumeOp(")");
    }
    this.skipNewlines();
    const body =
      this.parseCommand(stopWords, stopOps) ?? ({ type: "sequence", items: [] } as AstNode);
    return { type: "function", name, body };
  }
}

export function parse(input: string, maxTokens = 8000): ParseResult {
  const { tokens, errors } = lex(input);
  const parser = new Parser(tokens, maxTokens);
  const ast = parser.parse();
  const unparsed = [...errors];
  // El parser guarda los restos en una propiedad privada; se exponen mediante
  // un acceso controlado para no duplicar la lógica de errores.
  const internal = parser as unknown as { unparsed: string[] };
  unparsed.push(...internal.unparsed.filter(Boolean));
  return { ast, unparsed, tokenCount: tokens.length };
}
