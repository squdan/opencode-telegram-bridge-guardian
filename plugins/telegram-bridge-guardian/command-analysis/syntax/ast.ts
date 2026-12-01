/*
 * AST mínimo de líneas de comandos POSIX.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export type Word = {
  /** Texto original, con comillas y escapes. */
  raw: string;
  /** Valor sin comillas; las expansiones se conservan tal cual. */
  text: string;
  /** Contiene una expansión no literal (`$`, backtick, `$()`). */
  dynamic: boolean;
  /** Contiene comodines sin comillas. */
  glob: boolean;
  /** Al menos una parte estaba entrecomillada. */
  quoted: boolean;
  /** Scripts internos de `$()` y backticks, para analizarlos aparte. */
  substitutions: string[];
  /** Variables de entorno referenciadas ($VAR, ${VAR}). */
  envRefs: string[];
};

export type Assignment = {
  name: string;
  value: string;
  word: Word;
};

export type Redirect = {
  op: string;
  fd?: number;
  target: Word;
};

export type AstNode =
  | { type: "sequence"; items: AstNode[] }
  | { type: "andOr"; items: AstNode[]; ops: Array<"&&" | "||" | null> }
  | { type: "pipeline"; commands: AstNode[]; pipeStderr?: boolean[] }
  | {
      type: "command";
      words: Word[];
      assignments: Assignment[];
      redirects: Redirect[];
    }
  | { type: "subshell"; body: AstNode }
  | { type: "group"; body: AstNode }
  | { type: "if"; branches: Array<{ condition: AstNode; body: AstNode }>; otherwise?: AstNode }
  | {
      type: "loop";
      kind: "for" | "while" | "until";
      variable?: string;
      words?: Word[];
      condition?: AstNode;
      body: AstNode;
    }
  | { type: "function"; name: string; body: AstNode }
  | { type: "case"; word: Word; arms: AstNode[] }
  | { type: "unparsed"; raw: string };

export type ParseResult = {
  ast: AstNode;
  unparsed: string[];
  tokenCount: number;
};
