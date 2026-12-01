/*
 * Dialecto PowerShell.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Cubre el subconjunto verificable: secuencias `;`, tuberías, `&&`/`||`,
 * variables `$env:` y rutas Windows. Los bloques de script, here-strings,
 * `-EncodedCommand` y construcciones dinámicas se marcan como no verificables.
 */
import type { AnalysisLimits, Platform } from "../model";
import type { ParseResult } from "../syntax/ast";
import { parse } from "../syntax/parser";
import { splitShellSegments } from "../syntax/heredocs";
import {
  POSIX_PATH_SEMANTICS,
  WIN32_PATH_SEMANTICS,
  type PathSemantics,
} from "../paths/semantics";
import { platformFamily } from "../paths/platform";
import { ALL_PLATFORMS } from "../paths/platform-groups";
import type { SegmentResult, ShellDialect } from "./types";

const UNSUPPORTED =
  /(?:^|[^\w])(?:for|foreach|while|do|switch|try|catch|finally|trap)\b|@\{|@\(|\$\{|-EncodedCommand|`|@["']/i;

function unparsed(text: string): ParseResult {
  return {
    ast: { type: "unparsed", raw: text },
    unparsed: [text],
    tokenCount: 0,
  };
}

function normalize(text: string): string {
  // `;` es separador de sentencias; el parser POSIX entiende `\n`, `|`, `&&`
  // y `||`. Las variables `$env:X` ya son dinámicas por contener `$`.
  // La barra invertida es separador de ruta en Windows, no un escape POSIX.
  return text.replace(/\\/g, "/").replace(/;\s*/g, "\n");
}

export class PowerShellDialect implements ShellDialect {
  readonly id: string = "powershell";
  readonly aliases: readonly string[] = ["powershell", "powershell.exe"];
  readonly family: string = "powershell";
  readonly platforms: readonly string[] = ALL_PLATFORMS;
  readonly paths = WIN32_PATH_SEMANTICS;

  pathsFor(platform?: Platform): PathSemantics {
    return platformFamily(platform) === "windows" || platformFamily(platform) === "msys"
      ? WIN32_PATH_SEMANTICS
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
    const normalizedHint = String(hint || "").toLowerCase();
    if (["powershell", "powershell.exe"].includes(normalizedHint)) return 1;
    if (normalizedHint === "pwsh") return 0.8;
    let score = platformFamily(platform) === "windows" ? 0.25 : 0.1;
    if (/\$env:|\b(?:Get|Set|New|Remove|Start|Stop|Invoke|Write|Test|Select|Copy|Move)-[A-Za-z]/.test(text)) {
      score += 0.6;
    }
    if (/-EncodedCommand\b/i.test(text)) score += 0.4;
    if (/-Command\b|-c\b/i.test(text)) score += 0.2;
    if (/%\w+%|(?:^|\s)-(?:Path|LiteralPath|Destination)\b/i.test(text)) score += 0.1;
    if (/@["']/.test(text)) score += 0.5;
    return Math.max(0, Math.min(1, score));
  }
}

export const POWERSHELL_DIALECT = new PowerShellDialect();
