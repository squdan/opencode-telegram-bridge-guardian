/*
 * Registro global de comandos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Un comando se define una sola vez por plataforma. El registro conserva
 * variantes del mismo id (por ejemplo `mkdir` POSIX y `mkdir` Windows) y
 * resuelve la que corresponde a la plataforma activa.
 */
import type { Capability } from "../model";
import { normalizePlatform } from "../paths/platform";
import { executableSuffixesFor } from "../paths/profile";
import type { CommandSpec } from "./types";

function unionCapabilities(
  left: Capability[] | undefined,
  right: Capability[] | undefined,
): Capability[] | undefined {
  if (!left && !right) return undefined;
  return [...new Set([...(left || []), ...(right || [])])];
}

function mergeSpec(base: CommandSpec, child: CommandSpec): CommandSpec {
  return {
    ...base,
    ...child,
    baseCapabilities: unionCapabilities(base.baseCapabilities, child.baseCapabilities),
    baseRisk: child.baseRisk ?? base.baseRisk,
    aliases: [...new Set([...(base.aliases || []), ...(child.aliases || [])])],
    platforms: child.platforms ?? base.platforms,
    dialects: child.dialects ?? base.dialects,
    options: { ...(base.options || {}), ...(child.options || {}) },
    positional: child.positional ?? base.positional,
    subcommands: { ...(base.subcommands || {}), ...(child.subcommands || {}) },
    delegate: child.delegate ?? base.delegate,
    handler: child.handler ?? base.handler,
    extends: undefined,
    notes: child.notes ?? base.notes,
  };
}

function matchesPlatform(spec: CommandSpec, platform?: string): boolean {
  if (!spec.platforms || !spec.platforms.length) return true;
  if (!platform) return true;
  const normalized = normalizePlatform(platform);
  return spec.platforms.some((item) => normalizePlatform(item) === normalized);
}

function matchesDialect(spec: CommandSpec, dialect?: string): boolean {
  if (!spec.dialects || !spec.dialects.length) return true;
  // Sin dialecto no se puede afirmar que el comando exista en el shell activo.
  // El analizador siempre lo pasa; el resto de llamadas conserva el contrato.
  if (!dialect) return true;
  const normalized = String(dialect).trim().toLowerCase();
  return spec.dialects.some((item) => item.toLowerCase() === normalized);
}

function normalizeProgramName(name: string, platform?: string): string {
  const normalized = String(name || "")
    .trim()
    .toLowerCase();
  const suffixes = executableSuffixesFor(platform);
  for (const suffix of suffixes) {
    if (suffix && normalized.endsWith(suffix)) {
      return normalized.slice(0, -suffix.length);
    }
  }
  return normalized;
}

export class CommandRegistry {
  private readonly specs = new Map<string, CommandSpec[]>();
  private readonly aliases = new Map<string, string>();
  // El catálogo es estático tras `registerCatalog`; memoizar evita re-fusionar
  // herencia y alias en cada token de cada análisis.
  private readonly resolved = new Map<string, CommandSpec | null>();

  register(...specs: CommandSpec[]): this {
    for (const spec of specs) {
      if (!spec?.id) continue;
      const current = this.specs.get(spec.id) || [];
      if (!current.includes(spec)) current.push(spec);
      this.specs.set(spec.id, current);
    }
    this.resolved.clear();
    return this;
  }

  private resolveExtends(spec: CommandSpec, seen: Set<string>): CommandSpec {
    if (!spec.extends) return spec;
    if (seen.has(spec.id)) return spec;
    seen.add(spec.id);
    const base = this.get(spec.extends);
    if (!base) return spec;
    return mergeSpec(this.resolveExtends(base, seen), spec);
  }

  private pick(id: string, platform?: string): CommandSpec | undefined {
    const variants = this.specs.get(id);
    if (!variants?.length) return undefined;
    if (!platform) return variants[0];
    const exact = variants.find((spec) => matchesPlatform(spec, platform) && !!spec.platforms?.length);
    if (exact) return exact;
    return variants.find((spec) => matchesPlatform(spec, platform));
  }

  get(id: string): CommandSpec | undefined {
    const spec = this.pick(id);
    if (!spec) return undefined;
    return this.resolveExtends(spec, new Set());
  }

  /** Resuelve por nombre de programa o alias para una plataforma concreta. */
  resolve(name: string, platform?: string, dialect?: string): CommandSpec | undefined {
    const normalized = normalizeProgramName(name, platform);
    if (!normalized) return undefined;
    const cacheKey = `${normalized}\u0000${platform || ""}\u0000${dialect || ""}`;
    if (this.resolved.has(cacheKey)) {
      return this.resolved.get(cacheKey) || undefined;
    }
    const resolved = this.resolveUncached(normalized, platform, dialect);
    this.resolved.set(cacheKey, resolved || null);
    return resolved;
  }

  private resolveUncached(
    normalized: string,
    platform?: string,
    dialect?: string,
  ): CommandSpec | undefined {
    const direct = this.specs.get(normalized);
    const aliased = direct ? undefined : this.aliases.get(normalized);
    const variants = direct || (aliased ? this.specs.get(aliased) : undefined);
    if (!variants?.length) return undefined;
    const candidates = variants.filter(
      (spec) => matchesPlatform(spec, platform) && matchesDialect(spec, dialect),
    );
    let best: CommandSpec | undefined;
    let bestScore = -1;
    for (const spec of candidates) {
      const baseScore = spec.support
        ? spec.support({ name: normalized, platform, dialect })
        : direct
          ? 1
          : 0.95;
      // Una variante que declara la plataforma activa es más específica que
      // una genérica con el mismo nombre.
      const specificity = spec.platforms?.length ? 0.25 : 0;
      const score = baseScore + specificity;
      if (score > bestScore) {
        best = spec;
        bestScore = score;
      }
    }
    return best ? this.resolveExtends(best, new Set()) : undefined;
  }

  resolveSubcommand(
    spec: CommandSpec,
    name: string,
    platform?: string,
    dialect?: string,
  ): CommandSpec | undefined {
    if (!spec.subcommands) return undefined;
    const normalized = String(name || "")
      .trim()
      .toLowerCase();
    const entry = spec.subcommands[normalized];
    if (!entry) return undefined;
    if (typeof entry === "string") return this.resolve(entry, platform, dialect);
    if (!matchesPlatform(entry, platform) || !matchesDialect(entry, dialect)) return undefined;
    return this.resolveExtends(entry, new Set([spec.id]));
  }

  /** Construye el índice de alias y detecta colisiones. */
  validate(): string[] {
    const errors: string[] = [];
    this.aliases.clear();
    this.resolved.clear();
    for (const variants of this.specs.values()) {
      for (const spec of variants) {
        for (const alias of spec.aliases || []) {
          const key = alias.trim().toLowerCase();
          if (!key) continue;
          const existing = this.aliases.get(key);
          if (existing && existing !== spec.id) {
            errors.push(`alias "${alias}" declarado por ${existing} y ${spec.id}`);
            continue;
          }
          if (this.specs.has(key) && key !== spec.id) {
            errors.push(`alias "${alias}" colisiona con el comando ${key}`);
            continue;
          }
          this.aliases.set(key, spec.id);
        }
        for (const [name, sub] of Object.entries(spec.subcommands || {})) {
          if (typeof sub === "string" && !this.specs.has(sub)) {
            errors.push(`subcomando ${spec.id}.${name} referencia a ${sub}, que no existe`);
          }
        }
        if (spec.extends && !this.specs.has(spec.extends)) {
          errors.push(`el comando ${spec.id} extiende a ${spec.extends}, que no existe`);
        }
        // Ciclos de herencia.
        const seen = new Set<string>();
        let cursor: CommandSpec | undefined = spec;
        while (cursor?.extends) {
          if (seen.has(cursor.id)) {
            errors.push(`herencia circular en ${spec.id}`);
            break;
          }
          seen.add(cursor.id);
          cursor = this.get(cursor.extends);
        }
      }
    }
    return errors;
  }

  list(): CommandSpec[] {
    return [...this.specs.values()].flat();
  }

  ids(): string[] {
    return [...this.specs.keys()];
  }
}

export const commandRegistry = new CommandRegistry();
