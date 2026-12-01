/*
 * Dialecto fish.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Cubre comandos simples, secuencias y tuberías. Los bloques `begin/end`,
 * `function`, `switch`, `while` y las sustituciones `( ... )` se marcan como
 * no verificables para no adivinar.
 */
import type { AnalysisLimits, Platform } from "../model";
import type { ParseResult } from "../syntax/ast";
import { parse } from "../syntax/parser";
import { splitShellSegments } from "../syntax/heredocs";
import { MSYS_PATH_SEMANTICS, POSIX_PATH_SEMANTICS, type PathSemantics } from "../paths/semantics";
import { platformFamily } from "../paths/platform";
import type { SegmentResult, ShellDialect } from "./types";

const UNSUPPORTED = /\b(?:begin|end|function|switch|case|while|for)\b|(?<![$\\])\((?!\()/;

function unparsed(text: string): ParseResult {
  return { ast: { type: "unparsed", raw: text }, unparsed: [text], tokenCount: 0 };
}

function normalize(text: string): string {
  return text
    .replace(/(^|[;&|]\s*)and\s+/gi, "$1&& ")
    .replace(/(^|[;&|]\s*)or\s+/gi, "$1|| ")
    .replace(/;\s*/g, "\n");
}

export class FishDialect implements ShellDialect {
  readonly id: string = "fish";
  readonly aliases: readonly string[] = ["fish"];
  readonly family: string = "fish";
  readonly platforms: readonly string[] = [
    "linux",
    "darwin",
    "freebsd",
    "openbsd",
    "netbsd",
    "sunos",
    "illumos",
    "aix",
    "android",
    "wsl",
    "cygwin",
    "msys",
    "win32",
    "windows",
  ];
  readonly paths = POSIX_PATH_SEMANTICS;

  pathsFor(platform?: Platform): PathSemantics {
    return platformFamily(platform) === "windows" || platformFamily(platform) === "msys"
      ? MSYS_PATH_SEMANTICS
      : POSIX_PATH_SEMANTICS;
  }

  parse(text: string, limits: AnalysisLimits): ParseResult {
    if (UNSUPPORTED.test(text)) return unparsed(text);
    return parse(normalize(text), limits.maxTokens);
  }

  segments(command: string): SegmentResult {
    if (UNSUPPORTED.test(command)) {
      return { segments: [command], ambiguous: true, shellText: command };
    }
    return splitShellSegments(normalize(command));
  }

  detect(text: string, platform?: Platform, hint?: string): number {
    return this.support(text, platform, hint);
  }

  support(text: string, platform?: Platform, hint?: string): number {
    if (String(hint || "").toLowerCase() === "fish") return 1;
    let score = platformFamily(platform) === "unknown" ? 0.1 : 0.2;
    if (/\b(?:set|setenv|functions|abbr|fish_|and\s+|or\s+)\b/.test(text)) score += 0.45;
    if (/\bbegin\b|\bend\b|\bfunction\b/.test(text)) score += 0.2;
    if (/\b(?:export|declare|typeset|local)\b/.test(text)) score -= 0.2;
    return Math.max(0, Math.min(1, score));
  }
}

export const FISH_DIALECT = new FishDialect();
