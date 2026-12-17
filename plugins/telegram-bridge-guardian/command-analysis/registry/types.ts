/*
 * Contrato del catálogo de comandos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Añadir un comando consiste en declarar un CommandSpec: capacidades base,
 * opciones con efecto, posicionales tipados, subcomandos por referencia y, si
 * hace falta, un handler para semántica especial. El algoritmo es genérico.
 */
import type { Capability, ObjectiveKind, RiskLevel } from "../model";

export type OptionValueRole =
  | "none"
  | "path"
  | "paths"
  | "url"
  | "ref"
  | "pattern"
  | "command"
  | "expression"
  | "package";

export type OptionSpec = {
  capabilities?: Capability[];
  severity?: RiskLevel;
  /** Cómo interpretar el valor que sigue a la opción. */
  value?: OptionValueRole;
  /** Efecto del valor cuando es una ruta. */
  effect?: "read" | "write" | "delete" | "meta";
  sensitive?: boolean;
};

export type PositionalSpec = {
  role:
    | "path"
    | "paths"
    | "url"
    | "ref"
    | "pattern"
    | "package"
    | "projectScript"
    | "number"
    | "text";
  effect?: "read" | "write" | "delete" | "meta";
  /** Cómo consumir este posicional (por defecto, uno). */
  consume?: "one" | "rest";
};

export type DelegationSpec = {
  /** "argv": el resto es otro comando; "shell": el resto es un script. */
  mode: "argv" | "shell";
  /** Plataforma efectiva del comando delegado (WSL, Wine, contenedores). */
  platform?: string;
  skipOptions?: boolean;
  skipAssignments?: boolean;
  skipNumbers?: boolean;
  /** Opciones cuyo valor debe saltarse junto con la opción. */
  optionsWithValue?: string[];
  /** Token que marca el inicio del comando delegado (p. ej. "--"). */
  stopAt?: string;
  /** Número mínimo de posicionales antes del comando delegado. */
  after?: number;
  /** Capacidades que añade la delegación (además de las del hijo). */
  capabilities?: Capability[];
  severity?: RiskLevel;
};

export type PathExpansion =
  | { ok: true; value: string }
  | {
      ok: false;
      reason: "dynamic" | "secret" | "unresolved" | "path-list";
      variable?: string;
    };

export type CommandContext = {
  base: string;
  args: import("../syntax/ast").Word[];
  assignments: import("../syntax/ast").Assignment[];
  redirects: import("../syntax/ast").Redirect[];
  cwd: string;
  workspaceRoot: string;
  safeRoots: readonly string[];
  toolchainRoots: readonly string[];
  projectScripts: Readonly<Record<string, string>>;
  projectScriptsKnown: boolean;
  platform: string;
  dialect: string;
  depth: number;
  paths: import("../paths/semantics").PathSemantics;
  /** true si el análisis corresponde al sistema anfitrión y puede leer su FS. */
  canUseHostFs: boolean;
  add: (
    capability: Capability,
    severity: RiskLevel,
    reason: string,
    extra?: {
      target?: string;
      targetKind?: import("../model").TargetKind;
      trusted?: boolean;
    },
  ) => void;
  deny: (reason: string) => void;
  objective: (kind: ObjectiveKind, summary: string, targets?: string[]) => void;
  inspectPath: (
    value: string,
    effect: "read" | "write" | "delete" | "meta" | "toolchain",
    reason: string,
  ) => void;
  /** Expande variables de entorno de ruta; nunca devuelve valores sensibles. */
  expandPath: (value: string) => PathExpansion;
  /** Sustituye variables locales conocidas de la secuencia actual. */
  resolveVariables?: (value: string) => string | null;
  /** Cambia el cwd virtual para los comandos siguientes de la secuencia. */
  chdir: (target: string) => void;
  analyzeWords: (words: import("../syntax/ast").Word[]) => void;
  /** Analiza palabras con otra plataforma (WSL, Wine, contenedores). */
  analyzeWordsAs: (platform: string, words: import("../syntax/ast").Word[]) => void;
  analyzeText: (text: string) => void;
  /** Analiza texto con otra plataforma, conservando el workspace del host. */
  analyzePlatform: (platform: string, text: string) => void;
  /** Analiza el texto con un dialecto concreto (powershell, cmd, posix). */
  analyzeDialect: (dialect: string, text: string) => void;
  /** Analiza el cuerpo de un intérprete (`node`, `python`, ...). */
  analyzeCode: (language: "js" | "python" | "generic", code: string) => void;
  analyzeAssignment: (assignment: import("../syntax/ast").Assignment) => void;
  optionValue: (names: string[], options?: { inline?: boolean }) => string | undefined;
  hasFlag: (names: string[]) => boolean;
  positionals: () => import("../syntax/ast").Word[];
  noteUnparsed: (value: string) => void;
};

export type CommandSpec = {
  id: string;
  summary: string;
  aliases?: string[];
  platforms?: string[];
  /** Dialectos en los que el comando existe. Vacío = cualquiera. */
  dialects?: string[];
  baseCapabilities?: Capability[];
  baseRisk?: RiskLevel;
  objective?: ObjectiveKind;
  options?: Record<string, OptionSpec>;
  positional?: PositionalSpec[];
  /** Subcomandos por referencia (`"git.push"`) o inline. */
  subcommands?: Record<string, string | CommandSpec>;
  delegate?: DelegationSpec;
  /** Semántica especial que no cabe en datos. */
  handler?: (ctx: CommandContext) => void;
  /** Compatibilidad declarada para desempatar variantes del mismo nombre. */
  support?: (context: {
    name: string;
    platform?: string;
    dialect?: string;
  }) => number;
  extends?: string;
  notes?: string;
};
