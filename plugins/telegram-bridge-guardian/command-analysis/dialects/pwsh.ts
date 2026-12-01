/*
 * Dialecto PowerShell 7 (`pwsh`), multiplataforma.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Comparte el subconjunto verificable de PowerShell, pero usa rutas POSIX
 * fuera de Windows y no confunde `pwsh` con Windows PowerShell.
 */
import type { AnalysisLimits, Platform } from "../model";
import type { ParseResult } from "../syntax/ast";
import { PowerShellDialect } from "./powershell";

export class PwshDialect extends PowerShellDialect {
  override readonly id: string = "pwsh";
  override readonly aliases: readonly string[] = ["pwsh", "pwsh.exe", "powershell-core"];
  override readonly family: string = "pwsh";

  override support(text: string, platform?: Platform, hint?: string): number {
    const normalizedHint = String(hint || "").toLowerCase();
    if (["pwsh", "pwsh.exe", "powershell-core"].includes(normalizedHint)) return 1;
    const base = super.support(text, platform, hint);
    return normalizedHint ? Math.max(0, base - 0.15) : base * 0.75;
  }

  override detect(text: string, platform?: Platform, hint?: string): number {
    return this.support(text, platform, hint);
  }

  override parse(text: string, limits: AnalysisLimits): ParseResult {
    return super.parse(text, limits);
  }
}

export const PWSH_DIALECT = new PwshDialect();
