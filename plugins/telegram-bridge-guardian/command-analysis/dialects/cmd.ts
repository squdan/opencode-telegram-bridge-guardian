/*
 * Dialecto cmd.exe.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Cubre separadores `&`, `&&`, `||`, `|`, variables `%VAR%` y rutas Windows.
 * `for`, `if`, `call`, `start`, `^` y `!VAR!` se marcan como no verificables.
 */
import type { AnalysisLimits, Platform } from "../model";
import type { ParseResult } from "../syntax/ast";
import { parse } from "../syntax/parser";
import { splitShellSegments } from "../syntax/heredocs";
import { replaceOutsideQuotes, stripQuotedContent } from "../syntax/quote-aware";
import { WIN32_PATH_SEMANTICS, type PathSemantics } from "../paths/semantics";
import { platformFamily } from "../paths/platform";
import { CMD_PLATFORMS } from "../paths/platform-groups";
import type { SegmentResult, ShellDialect } from "./types";

const UNSUPPORTED =
  /(?:^|[^\w])(?:for|if|goto|call|start|shift|setlocal|endlocal)\b|\^|![\w]+!|<<|>>\s*&/i;

function unparsed(text: string): ParseResult {
  return {
    ast: { type: "unparsed", raw: text },
    unparsed: [text],
    tokenCount: 0,
  };
}

function normalize(text: string): string {
  let normalized = text
    .replace(/^\s*@/gm, "")
    .replace(/^\s*(?:rem\b|::).*$/gim, "")
    .replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, "$$$1");
  const conjunction = "\u0000";
  normalized = normalized.replace(/&&/g, conjunction);
  normalized = replaceOutsideQuotes(normalized, "\\", "/", {
    backslashEscapes: false,
  });
  normalized = replaceOutsideQuotes(normalized, "&", "\n", {
    backslashEscapes: false,
  });
  normalized = replaceOutsideQuotes(normalized, ";", "\n", {
    backslashEscapes: false,
  });
  return normalized.replace(/\u0000/g, "&&");
}

export class CmdDialect implements ShellDialect {
  readonly id: string = "cmd";
  readonly aliases: readonly string[] = ["cmd", "cmd.exe", "batch"];
  readonly family: string = "cmd";
  readonly platforms = CMD_PLATFORMS;
  readonly paths = WIN32_PATH_SEMANTICS;

  pathsFor(_platform?: Platform): PathSemantics {
    return WIN32_PATH_SEMANTICS;
  }

  parse(text: string, limits: AnalysisLimits): ParseResult {
    if (UNSUPPORTED.test(stripQuotedContent(text))) return unparsed(text);
    return parse(normalize(text), limits.maxTokens);
  }

  segments(command: string): SegmentResult {
    if (UNSUPPORTED.test(stripQuotedContent(command))) {
      return { segments: [command], ambiguous: true, shellText: command };
    }
    return splitShellSegments(normalize(command));
  }

  detect(text: string, platform?: Platform, hint?: string): number {
    return this.support(text, platform, hint);
  }

  support(text: string, platform?: Platform, hint?: string): number {
    const normalizedHint = String(hint || "").toLowerCase();
    if (["cmd", "cmd.exe", "batch"].includes(normalizedHint)) return 1;
    let score = platformFamily(platform) === "windows" ? 0.35 : 0;
    if (/%[A-Za-z_][A-Za-z0-9_]*%|%[A-Za-z]\b|\b(?:dir|copy|move|del|erase|rd|rmdir|type|where|findstr|reg|sc|schtasks|taskkill|icacls|robocopy)\b/i.test(text)) {
      score += 0.55;
    }
    if (/(?:^|\s)\/[a-z?](?:\s|$)/i.test(text)) score += 0.15;
    if (/\b(?:Get|Set|New|Remove|Start|Stop|Invoke|Write|Test|Select|Copy|Move)-[A-Za-z]|\$env:/i.test(text)) {
      score -= 0.45;
    }
    return Math.max(0, Math.min(1, score));
  }
}

export const CMD_DIALECT = new CmdDialect();
