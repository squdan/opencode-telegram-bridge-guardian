/*
 * Registro de dialectos de shell.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Añadir un dialecto es registrar una clase que implemente `ShellDialect`.
 * El analizador no cambia. La selección usa `support()` y conserva la
 * ambigüedad como revisión.
 */
import { normalizePlatform, platformFamily } from "../paths/platform";
import { selectBest, type SelectionResult } from "../selection/support";
import type { ShellDialect } from "./types";

export type DialectSelection = SelectionResult<ShellDialect> & {
  alternatives: Array<{ value: ShellDialect; score: number; reasons: string[] }>;
};

export class DialectRegistry {
  private readonly dialects = new Map<string, ShellDialect>();
  private readonly aliases = new Map<string, string>();

  register(...dialects: ShellDialect[]): this {
    for (const dialect of dialects) {
      this.dialects.set(dialect.id, dialect);
      for (const alias of dialect.aliases || []) {
        this.aliases.set(String(alias).toLowerCase(), dialect.id);
      }
    }
    return this;
  }

  get(id: string | undefined): ShellDialect | undefined {
    if (!id) return undefined;
    const key = String(id).trim().toLowerCase();
    return this.dialects.get(key) || this.dialects.get(this.aliases.get(key) || "");
  }

  list(): ShellDialect[] {
    return [...this.dialects.values()];
  }

  forPlatform(platform: string | undefined): ShellDialect[] {
    if (!platform) return this.list();
    const normalized = normalizePlatform(platform);
    const family = platformFamily(normalized);
    const matches = this.list().filter((dialect) =>
      dialect.platforms.some((item) => {
        const candidate = normalizePlatform(item);
        return candidate === normalized || platformFamily(candidate) === family;
      }),
    );
    return matches;
  }

  /**
   * Devuelve los candidatos ordenados por `support`. Si no hay coincidencia,
   * devuelve todos para que el analizador pueda aplicar fail-closed.
   */
  detect(text: string, platform?: string, hint?: string): ShellDialect[] {
    return this.select(text, platform, hint).alternatives.map((item) => item.value);
  }

  select(text: string, platform?: string, hint?: string): DialectSelection {
    const explicit = this.get(hint);
    if (explicit) {
      return {
        best: explicit,
        score: 1,
        ambiguous: false,
        alternatives: [],
        reason: "pista de shell explícita",
      };
    }
    const firstToken = String(text || "")
      .trim()
      .split(/[\s;&|]+/)[0]
      ?.replace(/^.*[\\/]/, "")
      .toLowerCase();
    const invoked = this.get(firstToken);
    if (invoked && firstToken !== "posix") {
      return {
        best: invoked,
        score: 1,
        ambiguous: false,
        alternatives: [],
        reason: `shell invocado (${firstToken})`,
      };
    }
    const candidates = this.forPlatform(platform).map((dialect) => ({
      value: dialect,
      score: dialect.support(text, platform, hint),
      reasons: [],
    }));
    const selected = selectBest(candidates, { minScore: 0.3, minMargin: 0.05 });
    return selected;
  }
}
