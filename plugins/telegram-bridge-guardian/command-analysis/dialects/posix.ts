/*
 * Dialecto POSIX (sh/bash/zsh/dash/ksh/fish en modo compatible).
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { AnalysisLimits, Platform } from "../model";
import type { ParseResult } from "../syntax/ast";
import { parse } from "../syntax/parser";
import { splitShellSegments } from "../syntax/heredocs";
import {
  CYGWIN_PATH_SEMANTICS,
  MSYS_PATH_SEMANTICS,
  POSIX_PATH_SEMANTICS,
  WSL_PATH_SEMANTICS,
  type PathSemantics,
} from "../paths/semantics";
import { platformFamily } from "../paths/platform";
import { POSIX_PLATFORMS } from "../paths/platform-groups";
import type { SegmentResult, ShellDialect } from "./types";

const POSIX_HINTS = ["bash", "sh", "zsh", "dash", "ksh", "ash", "mksh", "posix"];

export class PosixDialect implements ShellDialect {
  readonly id = "posix";
  readonly aliases = POSIX_HINTS;
  readonly family = "posix";
  readonly platforms = POSIX_PLATFORMS;
  readonly paths = POSIX_PATH_SEMANTICS;

  pathsFor(platform?: Platform): PathSemantics {
    switch (platformFamily(platform)) {
      case "wsl":
        return WSL_PATH_SEMANTICS;
      case "cygwin":
        return CYGWIN_PATH_SEMANTICS;
      case "msys":
      case "windows":
        return MSYS_PATH_SEMANTICS;
      default:
        return POSIX_PATH_SEMANTICS;
    }
  }

  parse(text: string, limits: AnalysisLimits): ParseResult {
    return parse(text, limits.maxTokens);
  }

  segments(command: string): SegmentResult {
    return splitShellSegments(command);
  }

  detect(text: string, platform?: Platform, hint?: string): number {
    return this.support(text, platform, hint);
  }

  support(text: string, platform?: Platform, hint?: string): number {
    const normalizedHint = String(hint || "").toLowerCase();
    if (POSIX_HINTS.includes(normalizedHint)) return 1;
    let score = platformFamily(platform) === "unknown" ? 0.2 : 0.55;
    if (platformFamily(platform) === "windows") score = 0.2;
    if (/\b(?:Get-\w+|Set-\w+|\$env:|%\w+%|![\w]+!)/.test(text)) score -= 0.4;
    if (/\b(?:cmd(?:\.exe)?|powershell|pwsh)\b/i.test(text)) score -= 0.3;
    if (/\b(?:if|for|while|case|function)\b|&&|\|\||\$\(|`/.test(text)) score += 0.2;
    return Math.max(0, Math.min(1, score));
  }
}

export const POSIX_DIALECT = new PosixDialect();
