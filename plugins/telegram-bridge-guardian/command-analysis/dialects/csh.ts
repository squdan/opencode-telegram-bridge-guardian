/*
 * Dialecto csh/tcsh.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Cubre comandos simples y tuberías. `setenv`, `foreach`, `if`, `switch`,
 * `while` y `source` con sintaxis csh se conservan como no verificables para
 * que el analizador no los confunda con POSIX.
 */
import type { AnalysisLimits, Platform } from "../model";
import type { ParseResult } from "../syntax/ast";
import { parse } from "../syntax/parser";
import { splitShellSegments } from "../syntax/heredocs";
import { POSIX_PATH_SEMANTICS, type PathSemantics } from "../paths/semantics";
import { platformFamily } from "../paths/platform";
import type { SegmentResult, ShellDialect } from "./types";

const UNSUPPORTED = /\b(?:setenv|foreach|end|if|switch|case|while|breaksw|goto|alias|unalias|source)\b|![^=\s]/;

function unparsed(text: string): ParseResult {
  return { ast: { type: "unparsed", raw: text }, unparsed: [text], tokenCount: 0 };
}

export class CshDialect implements ShellDialect {
  readonly id: string = "csh";
  readonly aliases: readonly string[] = ["csh", "tcsh"];
  readonly family: string = "csh";
  readonly platforms: readonly string[] = [
    "linux",
    "darwin",
    "freebsd",
    "openbsd",
    "netbsd",
    "sunos",
    "illumos",
    "aix",
    "wsl",
    "cygwin",
    "msys",
  ];
  readonly paths = POSIX_PATH_SEMANTICS;

  pathsFor(_platform?: Platform): PathSemantics {
    return POSIX_PATH_SEMANTICS;
  }

  parse(text: string, limits: AnalysisLimits): ParseResult {
    if (UNSUPPORTED.test(text)) return unparsed(text);
    return parse(text, limits.maxTokens);
  }

  segments(command: string): SegmentResult {
    if (UNSUPPORTED.test(command)) {
      return { segments: [command], ambiguous: true, shellText: command };
    }
    return splitShellSegments(command);
  }

  detect(text: string, platform?: Platform, hint?: string): number {
    return this.support(text, platform, hint);
  }

  support(text: string, platform?: Platform, hint?: string): number {
    const normalizedHint = String(hint || "").toLowerCase();
    if (["csh", "tcsh"].includes(normalizedHint)) return 1;
    let score = platformFamily(platform) === "unknown" ? 0.05 : 0.1;
    if (/\b(?:setenv|foreach|end|breaksw)\b/.test(text)) score += 0.5;
    return Math.max(0, Math.min(1, score));
  }
}

export const CSH_DIALECT = new CshDialect();
