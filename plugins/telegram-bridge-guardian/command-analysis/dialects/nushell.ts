/*
 * Dialecto Nushell.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Cubre secuencias y tuberías simples. `def`, `let`, `mut`, `use`, closures y
 * bloques `{ ... }` se marcan como no verificables.
 */
import type { AnalysisLimits, Platform } from "../model";
import type { ParseResult } from "../syntax/ast";
import { parse } from "../syntax/parser";
import { splitShellSegments } from "../syntax/heredocs";
import { replaceOutsideQuotes, stripQuotedContent } from "../syntax/quote-aware";
import { MSYS_PATH_SEMANTICS, POSIX_PATH_SEMANTICS, WIN32_PATH_SEMANTICS, type PathSemantics } from "../paths/semantics";
import { platformFamily } from "../paths/platform";
import type { SegmentResult, ShellDialect } from "./types";

const UNSUPPORTED = /\b(?:def|let|mut|use|module|export|for|while|if|match|try|catch)\b|[{}]/;

function unparsed(text: string): ParseResult {
  return { ast: { type: "unparsed", raw: text }, unparsed: [text], tokenCount: 0 };
}

export class NushellDialect implements ShellDialect {
  readonly id: string = "nushell";
  readonly aliases: readonly string[] = ["nu", "nushell"];
  readonly family: string = "nushell";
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
    switch (platformFamily(platform)) {
      case "windows":
        return WIN32_PATH_SEMANTICS;
      case "msys":
        return MSYS_PATH_SEMANTICS;
      default:
        return POSIX_PATH_SEMANTICS;
    }
  }

  private normalize(text: string): string {
    return replaceOutsideQuotes(text, ";", "\n");
  }

  parse(text: string, limits: AnalysisLimits): ParseResult {
    if (UNSUPPORTED.test(stripQuotedContent(text))) return unparsed(text);
    return parse(this.normalize(text), limits.maxTokens);
  }

  segments(command: string): SegmentResult {
    if (UNSUPPORTED.test(stripQuotedContent(command))) {
      return { segments: [command], ambiguous: true, shellText: command };
    }
    return splitShellSegments(this.normalize(command));
  }

  detect(text: string, platform?: Platform, hint?: string): number {
    return this.support(text, platform, hint);
  }

  support(text: string, platform?: Platform, hint?: string): number {
    const normalizedHint = String(hint || "").toLowerCase();
    if (["nu", "nushell"].includes(normalizedHint)) return 1;
    let score = platformFamily(platform) === "unknown" ? 0.05 : 0.15;
    // Una tubería genérica también existe en POSIX: no debe provocar un empate
    // artificial con Nushell. Solo se suma cuando aparece sintaxis específica.
    if (/\$env\.|\b(?:let|mut|def|use|module)\b/.test(text)) score += 0.4;
    else if (/\|\s*(?:where|select|get|each|into|sort-by|group-by|length|describe|math|uniq-by)\b/i.test(text)) score += 0.45;
    return Math.max(0, Math.min(1, score));
  }
}

export const NUSHELL_DIALECT = new NushellDialect();
