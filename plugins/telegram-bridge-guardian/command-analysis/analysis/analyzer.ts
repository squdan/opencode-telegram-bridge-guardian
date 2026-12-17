/*
 * Analizador genérico de líneas de comandos POSIX.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Recorre el AST, resuelve cada programa contra el catálogo y agrega hallazgos.
 * No conoce permisos, Telegram ni OpenCode: devuelve hechos y una recomendación
 * que cada adaptador puede usar o endurecer.
 */
import {
  containmentOf,
  createContainmentCache,
  type ContainmentCache,
  isBenignExpansion,
  isDynamicValue,
  isNullDevicePath,
  isSecretPath,
  isWildcardValue,
  stripPathExpansion,
  stripQuotes,
} from "../paths/containment";
import { pathSemanticsFor, isKnownPlatform, type PathSemantics } from "../paths/semantics";
import { defaultDialectFor, detectPlatform, detectShellHint, normalizePlatform } from "../paths/platform";
import type {
  AnalysisRequest,
  AnalysisResult,
  Capability,
  Finding,
  Objective,
  ObjectiveKind,
  ReasonCode,
  ReasonParams,
  RiskLevel,
  TargetKind,
  Verdict,
} from "../model";
import { DEFAULT_LIMITS, maxRisk } from "../model";
import { classifyReason } from "./reason-codes";
import { expandEnvPath } from "../paths/env-paths";
import { POSIX_DIALECT } from "../dialects/posix";
import { POWERSHELL_DIALECT } from "../dialects/powershell";
import { PWSH_DIALECT } from "../dialects/pwsh";
import { CMD_DIALECT } from "../dialects/cmd";
import { FISH_DIALECT } from "../dialects/fish";
import { CSH_DIALECT } from "../dialects/csh";
import { NUSHELL_DIALECT } from "../dialects/nushell";
import { DialectRegistry } from "../dialects/registry";
import type { ShellDialect } from "../dialects/types";
import type { Assignment, AstNode, Word } from "../syntax/ast";
import { extractHeredocs } from "../syntax/heredocs";
import { maskCodeLiterals } from "../syntax/code-literals";
import { commandRegistry } from "../registry/registry";
import type { CommandContext, CommandSpec } from "../registry/types";
import {
  parseArgs,
  type ParsedArgs,
  type ParsedOption,
} from "./args";
import { registerCatalog } from "../catalog/index.ts";

registerCatalog();

type Scope = {
  cwd: string;
  depth: number;
  dialect?: ShellDialect;
  paths?: PathSemantics;
  /** Plataforma efectiva; permite WSL, Wine y contenedores. */
  platform?: string;
  /** Variables locales simples conocidas durante la secuencia. */
  vars?: Map<string, string | null>;
};

export type AnalysisDependencies = {
  registry: typeof commandRegistry;
  dialects: DialectRegistry;
};

const DEFAULT_DIALECTS = new DialectRegistry().register(
  POSIX_DIALECT,
  POWERSHELL_DIALECT,
  PWSH_DIALECT,
  CMD_DIALECT,
  FISH_DIALECT,
  CSH_DIALECT,
  NUSHELL_DIALECT,
);

export function createDefaultAnalysisDependencies(): AnalysisDependencies {
  return { registry: commandRegistry, dialects: DEFAULT_DIALECTS };
}

const DANGEROUS_ENV = new Set([
  "GIT_EXTERNAL_DIFF",
  "GIT_PAGER",
  "GIT_EDITOR",
  "GIT_SSH",
  "GIT_SSH_COMMAND",
  "GIT_CONFIG",
  "GIT_CONFIG_GLOBAL",
  "GIT_CONFIG_SYSTEM",
  "PAGER",
  "EDITOR",
  "VISUAL",
  "SSH_ASKPASS",
  "SUDO_ASKPASS",
  "LESSOPEN",
  "LESSCLOSE",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "NODE_OPTIONS",
  "NODE_PATH",
  "BASH_ENV",
  "ENV",
  "PYTHONSTARTUP",
  "PYTHONPATH",
  "PERL5OPT",
  "RUBYOPT",
  "JAVA_TOOL_OPTIONS",
  "_JAVA_OPTIONS",
]);

function isNumericDuration(value: string): boolean {
  return /^\d+(?:\.\d+)?(?:ms|s|m|h|d)?$/i.test(value);
}

class Analyzer {
  private readonly request: AnalysisRequest;
  private readonly workspaceRoot: string;
  private readonly safeRoots: readonly string[];
  private readonly toolchainRoots: readonly string[];
  private readonly projectScripts: Readonly<Record<string, string>>;
  private readonly projectScriptsKnown: boolean;
  private readonly cwdStart: string;
  private readonly limits: { maxDepth: number; maxTokens: number };
  private readonly registry: typeof commandRegistry;
  private readonly dialects: DialectRegistry;
  private readonly paths: PathSemantics;
  private readonly platform: string;
  private readonly shellHint: string | undefined;
  private readonly env: Readonly<Record<string, string | undefined>>;
  private readonly home: string;
  private readonly selectedDialects = new Set<string>();
  private primaryDialect = "posix";
  private selectionCaptured = false;
  private dialectScore = 0;
  private dialectReason = "";
  private dialectAmbiguous = false;
  private dialectAlternatives: Array<{ id: string; score: number; reason?: string }> = [];

  private capabilities = new Set<Capability>();
  private findings: Finding[] = [];
  private objectives: Objective[] = [];
  private reasons: string[] = [];
  private readonly reasonCodesByText = new Map<string, ReasonCode>();
  private unparsed: string[] = [];
  private risk: RiskLevel = "bajo";
  private denyRequested = false;
  private denyReason = "";
  private denyCode: ReasonCode | undefined;
  private denyParams: ReasonParams | undefined;
  private compound = false;
  private sawDynamic = false;
  private sawGlob = false;
  private hadWriteRedirect = false;
  private outsideWrite = false;
  private resourceOutsideRead = false;
  private readonly containmentCache: ContainmentCache = createContainmentCache();

  constructor(request: AnalysisRequest, dependencies?: Partial<AnalysisDependencies>) {
    this.request = request;
    this.workspaceRoot = request.workspaceRoot || ".";
    this.safeRoots = request.safeRoots || [];
    this.toolchainRoots = request.toolchainRoots || [];
    this.projectScripts = request.projectScripts || {};
    this.projectScriptsKnown = request.projectScriptsKnown === true;
    this.cwdStart = request.cwd || this.workspaceRoot;
    this.limits = { ...DEFAULT_LIMITS, ...(request.limits || {}) };
    this.registry = dependencies?.registry || commandRegistry;
    this.dialects = dependencies?.dialects || DEFAULT_DIALECTS;
    this.platform = request.platform
      ? normalizePlatform(request.platform)
      : detectPlatform(process.platform, process.env, this.workspaceRoot);
    this.paths = pathSemanticsFor(this.platform);
    this.shellHint =
      request.shell || (request.platform ? undefined : detectShellHint(process.env, this.platform));
    this.env = request.env || process.env;
    this.home = request.home || process.env.HOME || process.env.USERPROFILE || "";
  }

  run(): AnalysisResult {
    const action = String(this.request.action || "")
      .trim()
      .toLowerCase();
    const command = String(this.request.command || "");
    const resources = (this.request.resources || []).map((item) => String(item || "").trim()).filter(Boolean);

    if (this.request.cwd && this.isOutside(this.request.cwd)) {
      this.add("outside.workspace", "crítico", "el comando se ejecuta en un cwd fuera del workspace y las rutas seguras", {
        target: this.request.cwd,
        targetKind: "file",
      });
      this.deny("el cwd está fuera del workspace y las rutas seguras");
    }

    this.analyzeResources(resources, action);

    if (["read", "view", "open"].includes(action)) {
      this.add("fs.read", "bajo", "lectura de rutas");
      if (!resources.length) this.add("unknown", "medio", "no se pudieron verificar las rutas de la lectura");
      if (resources.length && resources.every((item) => !isWildcardValue(item) && !isDynamicValue(item))) {
        this.objective("read", "Leer archivos concretos", resources);
      }
    } else if (["glob", "grep", "search", "list", "find", "ls"].includes(action)) {
      this.add("fs.read", "bajo", "búsqueda o listado");
      if (!resources.length) this.add("unknown", "medio", "búsqueda sin rutas concretas");
    } else if (["edit", "write", "patch", "create"].includes(action)) {
      this.add("fs.write", "medio", "modifica archivos");
      this.objective("write", "Modificar archivos", resources);
    } else if (["delete", "remove"].includes(action)) {
      this.add("fs.delete", "alto", "elimina archivos");
      this.add("fs.write", "medio", "modifica el sistema de archivos");
      this.objective("delete", "Eliminar archivos", resources);
    } else if (["move", "rename"].includes(action)) {
      this.add("fs.write", "medio", "mueve archivos");
      this.objective("write", "Mover o renombrar archivos", resources);
    } else if (["webfetch", "fetch", "http", "url", "web"].includes(action)) {
      this.analyzeWebfetch(resources, command);
    } else if (["bash", "shell", "execute", "exec", "run", "command", "terminal"].includes(action)) {
      if (!command.trim()) {
        this.add("unknown", "medio", "no se pudo obtener el comando de la solicitud");
      } else {
        this.analyzeText(command, { cwd: this.cwdStart, depth: 0, vars: new Map() });
      }
    } else if (action === "external_directory") {
      this.add("fs.read", "bajo", "acceso a un directorio autorizado por OpenCode");
      const unverifiable =
        resources.length === 0 ||
        resources.some(
          (resource) => isDynamicValue(resource) || isWildcardValue(resource) || isSecretPath(resource),
        );
      if (unverifiable) {
        // Una acción external_directory sin ruta resuelta no puede saltarse la
        // contención mediante la excepción de `unknown`.
        this.add(
          "outside.workspace",
          "alto",
          "directorio externo sin ruta verificable dentro del workspace y las rutas seguras",
        );
        this.add("unknown", "medio", "no se pudo verificar la ruta del directorio externo");
      }
      if (command.trim()) {
        this.analyzeText(command, { cwd: this.cwdStart, depth: 0, vars: new Map() });
      }
    } else if (command.trim()) {
      this.analyzeText(command, { cwd: this.cwdStart, depth: 0, vars: new Map() });
    } else {
      this.add("unknown", "medio", "acción no analizada");
    }

    return this.finalize();
  }

  private analyzeResources(resources: string[], action: string): void {
    for (const raw of resources) {
      let resource = raw;
      if (isSecretPath(resource)) {
        this.add("secrets.read", "crítico", `la solicitud afecta a una ruta sensible (${resource})`, {
          target: resource,
          targetKind: "file",
        });
        continue;
      }
      if (isDynamicValue(resource)) {
        const expansion = expandEnvPath(resource, { env: this.env, home: this.home });
        if (expansion.ok) {
          resource = expansion.value;
          if (isSecretPath(resource)) {
            this.add("secrets.read", "crítico", `la solicitud afecta a una ruta sensible (${resource})`, {
              target: resource,
              targetKind: "file",
            });
            continue;
          }
        } else if (expansion.reason === "secret") {
          this.add(
            "secrets.read",
            "crítico",
            `la solicitud usa una variable de entorno sensible (${expansion.variable || "?"})`,
            {
              target: expansion.variable,
              targetKind: "environment",
            },
          );
          continue;
        } else {
          this.add("unknown", "medio", "la solicitud usa patrones o rutas dinámicas", {
            target: resource,
            targetKind: "file",
          });
          continue;
        }
      }
      if (isWildcardValue(resource)) {
        this.add("unknown", "medio", "la solicitud usa patrones o rutas dinámicas", {
          target: resource,
          targetKind: "file",
        });
        continue;
      }
      if (this.isOutside(resource)) {
        const readOnly = ["read", "view", "open", "glob", "grep", "search", "list", "find", "ls"].includes(
          action,
        );
        this.add(
          "outside.workspace",
          readOnly ? "medio" : "crítico",
          `la solicitud apunta fuera del workspace y las rutas seguras (${resource})`,
          { target: resource, targetKind: "file" },
        );
        if (readOnly) this.resourceOutsideRead = true;
        else this.deny(`la solicitud apunta fuera del workspace y las rutas seguras (${resource})`);
      }
    }
  }

  private analyzeWebfetch(resources: string[], command: string): void {
    const target = (resources[0] || command || "").trim();
    const lower = target.toLowerCase();
    this.add("net.outbound", "medio", "acceso de red", { target, targetKind: "url" });
    if (!target) {
      this.add("unknown", "medio", "no se pudo identificar la URL solicitada");
      return;
    }
    if (
      lower.startsWith("file:") ||
      /^(?:https?:\/\/)?(?:localhost|127(?:\.\d+){3}|\[::1\])(?::|\/|$)/i.test(lower) ||
      /^https?:\/\/(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(lower) ||
      lower.includes("169.254.169.254") ||
      /^https?:\/\/[^/\s]+@/i.test(lower)
    ) {
      this.add("unknown", "crítico", "la URL apunta a un recurso local, privado o con credenciales", {
        target,
        targetKind: "url",
      });
      this.deny("la URL apunta a un recurso local, privado o con credenciales");
    }
  }

  private analyzeText(input: string, scope: Scope, forcedDialect?: ShellDialect): void {
    if (!input.trim()) return;
    if (scope.depth > this.limits.maxDepth) {
      this.add("unknown", "medio", "anidamiento de comandos demasiado profundo");
      this.unparsed.push("profundidad máxima");
      return;
    }
    const platform = scope.platform || this.platform;
    const dialect = forcedDialect || scope.dialect || this.selectDialect(
      input,
      platform,
      scope.platform ? undefined : this.shellHint,
    );
    this.selectedDialects.add(dialect.id);
    const activeScope: Scope = {
      ...scope,
      dialect,
      platform,
      paths: dialect.pathsFor?.(platform) || (scope.platform ? pathSemanticsFor(platform) : this.paths),
    };
    const extracted = extractHeredocs(input);
    if (extracted.ambiguous) this.unparsed.push("heredoc sin cerrar");
    const { ast, unparsed } = dialect.parse(extracted.masked, this.limits);
    for (const item of unparsed) this.unparsed.push(item);
    this.analyzeNode(ast, activeScope);
    for (const heredoc of extracted.heredocs) {
      if (!heredoc.body.trim()) continue;
      if (heredoc.shell) {
        this.analyzeText(heredoc.body, {
          cwd: scope.cwd,
          depth: scope.depth + 1,
          dialect,
          platform,
          paths: activeScope.paths,
        });
        continue;
      }
      // El cuerpo de `node - <<'EOF'` o `python - <<'PY'` es código, no shell:
      // se analiza con su propio lenguaje para no perder escrituras o red.
      if (heredoc.interpreter) {
        this.analyzeCodeBody(heredoc.interpreter, heredoc.body, activeScope);
      }
    }
  }

  private recordSelection(
    dialect: ShellDialect,
    score: number,
    reason: string,
    ambiguous: boolean,
    alternatives: Array<{ id: string; score: number; reason?: string }>,
  ): void {
    if (this.selectionCaptured) return;
    this.selectionCaptured = true;
    this.primaryDialect = dialect.id;
    this.dialectScore = score;
    this.dialectReason = reason;
    this.dialectAmbiguous = ambiguous;
    this.dialectAlternatives = alternatives;
  }

  private selectDialect(
    input: string,
    platform = this.platform,
    hint = this.shellHint,
  ): ShellDialect {
    const explicit = this.dialects.get(this.request.dialect);
    if (explicit) {
      this.recordSelection(explicit, 1, "dialecto solicitado explícitamente", false, []);
      return explicit;
    }
    if (this.request.dialect) {
      this.add("unknown", "medio", `dialecto desconocido (${this.request.dialect})`);
      const fallback = this.dialects.get(defaultDialectFor(platform)) || POSIX_DIALECT;
      this.recordSelection(fallback, 0, `dialecto desconocido (${this.request.dialect})`, true, []);
      return fallback;
    }
    if (!isKnownPlatform(platform)) {
      this.add("unknown", "medio", `plataforma desconocida (${platform})`);
    }
    const selection = this.dialects.select(input, platform, hint);
    if (selection.best) {
      if (selection.ambiguous) {
        this.add("unknown", "medio", "dialecto de shell ambiguo; se revisa con el candidato más probable");
      }
      this.recordSelection(
        selection.best,
        selection.score,
        selection.reason,
        selection.ambiguous,
        selection.alternatives.map((item) => ({
          id: item.value.id,
          score: item.score,
          reason: item.reasons.join("; ") || undefined,
        })),
      );
      return selection.best;
    }
    if (selection.ambiguous) {
      this.add("unknown", "medio", "dialecto de shell ambiguo; se revisa con el candidato más probable");
    }
    // Sin pistas suficientes se usa el dialecto de la plataforma; la cobertura
    // real del parser seguirá decidiendo si el comando es `unknown`.
    const fallback = this.dialects.get(defaultDialectFor(platform)) || POSIX_DIALECT;
    this.recordSelection(
      fallback,
      selection.score,
      selection.reason,
      selection.ambiguous,
      selection.alternatives.map((item) => ({
        id: item.value.id,
        score: item.score,
        reason: item.reasons.join("; ") || undefined,
      })),
    );
    return fallback;
  }

  private analyzeNode(node: AstNode, scope: Scope): { cwd: string } {
    switch (node.type) {
      case "sequence": {
        if (node.items.length > 1) this.compound = true;
        let cwd = scope.cwd;
        for (const item of node.items) {
          const result = this.analyzeNode(item, { ...scope, cwd });
          cwd = result.cwd;
        }
        return { cwd };
      }
      case "andOr": {
        if (node.items.length > 1) this.compound = true;
        let cwd = scope.cwd;
        for (const item of node.items) {
          const result = this.analyzeNode(item, { ...scope, cwd });
          cwd = result.cwd;
        }
        return { cwd };
      }
      case "pipeline": {
        if (node.commands.length > 1) this.compound = true;
        const hadNetwork = this.hasCapability("net.outbound");
        for (const command of node.commands) {
          this.analyzeNode(command, { ...scope });
        }
        if (node.commands.length > 1) {
          const networkSource = hadNetwork || this.hasCapability("net.outbound");
          const sinks = this.pipelineShellSinks(node);
          if (networkSource && sinks.length) {
            this.add("proc.exec", "crítico", `descarga contenido remoto y lo ejecuta (${sinks.join(", ")})`);
            this.deny("descarga contenido remoto y lo ejecuta directamente");
          }
          const decodesHidden = node.commands.some((command) => {
            if (command.type !== "command" || !command.words.length) return false;
            if (this.basename(command.words[0]!.text) !== "base64") return false;
            return command.words
              .slice(1)
              .some((word) => ["-d", "--decode"].includes(word.text));
          });
          if (decodesHidden && sinks.length) {
            this.add("proc.exec", "crítico", "decodifica contenido oculto y lo ejecuta");
            this.deny("decodifica contenido oculto y lo ejecuta directamente");
          }
        }
        return { cwd: scope.cwd };
      }
      case "command":
        return this.analyzeCommand(node, scope);
      case "subshell": {
        this.compound = true;
        this.analyzeNode(node.body, { ...scope, cwd: scope.cwd });
        return { cwd: scope.cwd };
      }
      case "group": {
        const result = this.analyzeNode(node.body, { ...scope });
        return { cwd: result.cwd };
      }
      case "if": {
        this.compound = true;
        let cwd = scope.cwd;
        for (const branch of node.branches) {
          const condition = this.analyzeNode(branch.condition, { ...scope, cwd });
          cwd = condition.cwd;
          const body = this.analyzeNode(branch.body, { ...scope, cwd });
          cwd = body.cwd;
        }
        if (node.otherwise) cwd = this.analyzeNode(node.otherwise, { ...scope, cwd }).cwd;
        return { cwd };
      }
      case "loop": {
        this.compound = true;
        let cwd = scope.cwd;
        if (node.condition) cwd = this.analyzeNode(node.condition, { ...scope, cwd }).cwd;
        for (const word of node.words || []) {
          if (word.glob) {
            this.sawGlob = true;
            this.add("unknown", "medio", "usa comodines de shell", { target: word.text });
          }
          if (word.dynamic) this.sawDynamic = true;
        }
        cwd = this.analyzeNode(node.body, { ...scope, cwd }).cwd;
        return { cwd };
      }
      case "function": {
        // Definir una función no la ejecuta.
        return { cwd: scope.cwd };
      }
      case "case": {
        this.compound = true;
        let cwd = scope.cwd;
        for (const arm of node.arms) cwd = this.analyzeNode(arm, { ...scope, cwd }).cwd;
        return { cwd };
      }
      case "unparsed": {
        this.unparsed.push(node.raw);
        return { cwd: scope.cwd };
      }
      default:
        return { cwd: scope.cwd };
    }
  }

  private pipelineShellSinks(node: AstNode & { type: "pipeline" }): string[] {
    const sinks: string[] = [];
    for (let index = 0; index < node.commands.length; index++) {
      const command = node.commands[index]!;
      if (command.type !== "command" || !command.words.length) continue;
      const base = this.basename(command.words[0]!.text);
      const isShell = ["sh", "bash", "zsh", "dash", "ksh", "python", "python3", "node", "perl", "ruby", "php"].includes(base);
      if (!isShell) continue;
      const args = command.words.slice(1);
      const inline = args.some((word) =>
        ["-c", "-e", "--eval", "-r", "-Command", "/c"].includes(word.text),
      );
      if (!inline && args.every((word) => word.text.startsWith("-") || !word.text)) {
        sinks.push(base);
      }
    }
    return sinks;
  }

  private analyzeCommand(node: AstNode & { type: "command" }, scope: Scope): { cwd: string } {
    for (const assignment of node.assignments) {
      this.analyzeAssignment(assignment, scope, node.words.length === 0);
    }
    for (const redirect of node.redirects) {
      this.analyzeRedirect(redirect.op, redirect.fd, redirect.target, scope);
    }
    for (const word of node.words) {
      for (const substitution of word.substitutions) {
        this.add("proc.exec", "medio", "usa sustitución de comandos", {
          target: substitution.trim(),
          targetKind: "command",
        });
        this.analyzeText(substitution, { cwd: scope.cwd, depth: scope.depth + 1 });
      }
    }

    if (!node.words.length) return { cwd: scope.cwd };

    const first = node.words[0]!;
    const paths = scope.paths || this.paths;
    const base = this.basename(first.text, paths);
    const args = node.words.slice(1);

    if (this.isExplicitPath(first.text)) {
      if (this.isOutside(first.text, scope.cwd, paths)) {
        this.add("outside.workspace", "alto", `el binario está fuera del workspace y las rutas seguras (${first.text})`, {
          target: first.text,
          targetKind: "file",
        });
      }
    }

    const spec = this.registry.resolve(base, scope.platform || this.platform, scope.dialect?.id);
    if (spec) {
      let nextCwd = scope.cwd;
      this.applySpec(spec, scope, args, node.assignments, node.redirects, base, (cwd) => {
        nextCwd = cwd;
      });
      return { cwd: nextCwd };
    }

    // Sin catálogo: un binario/script explícito del workspace es `runtime`;
    // un programa desconocido del PATH es `unknown`. Nunca se adivina.
    if (this.isExplicitPath(first.text)) {
      if (this.isOutside(first.text, scope.cwd, paths)) {
        this.add("runtime", "alto", `ejecuta un binario fuera del workspace (${first.text})`, {
          target: first.text,
          targetKind: "file",
        });
      } else {
        this.add("runtime", "medio", `ejecuta un binario del workspace (${first.text})`, {
          target: first.text,
          targetKind: "file",
        });
      }
      this.objective("execute", `Ejecutar ${first.text}`, [first.text]);
    } else {
      this.add("unknown", "medio", `comando no analizado (${base})`, {
        target: base,
        targetKind: "command",
      });
    }
    for (const word of node.words) {
      if (isSecretPath(word.text)) {
        this.add("secrets.read", "crítico", "el comando menciona una ruta o credencial sensible", {
          target: word.text,
          targetKind: "file",
        });
      }
      if (word.dynamic && !isBenignExpansion(word.text)) {
        this.sawDynamic = true;
        this.add("unknown", "medio", "usa expansión dinámica", { target: word.text });
      }
      if (word.dynamic && isBenignExpansion(word.text) && this.isExplicitPath(word.text)) {
        const expansion = expandEnvPath(word.text, { env: this.env, home: this.home });
        if (expansion.ok) {
          this.inspectPath(expansion.value, "read", "ruta expandida", scope);
        }
      }
      if (word.glob || isWildcardValue(word.text)) {
        this.sawGlob = true;
        this.add("unknown", "medio", "usa comodines de shell", { target: word.text });
      }
      if (this.isExplicitPath(word.text)) {
        this.inspectPath(word.text, "read", "ruta mencionada por un comando desconocido", scope);
      }
    }
    return { cwd: scope.cwd };
  }

  private resolveScopeVariables(value: string, scope: Scope): string | null {
    if (!scope.vars || scope.vars.size === 0) return value;
    let unresolved = false;
    const resolved = value.replace(
      /\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,
      (match, braced: string | undefined, plain: string | undefined) => {
        const name = braced || plain || "";
        if (!name || !scope.vars!.has(name)) return match;
        const replacement = scope.vars!.get(name);
        if (replacement === null || replacement === undefined) {
          unresolved = true;
          return match;
        }
        return replacement;
      },
    );
    return unresolved ? null : resolved;
  }

  private rememberAssignment(assignment: Assignment, scope: Scope): void {
    if (!scope.vars) return;
    const name = assignment.name;
    if (!name || name.toUpperCase() === "PATH" || DANGEROUS_ENV.has(name.toUpperCase())) return;
    const substitutions = assignment.word.substitutions || [];
    const value = assignment.value || "";
    if (
      substitutions.length === 1 &&
      (/^\s*(?:\$\(|`)/.test(value) || value.includes(substitutions[0] || "\u0000"))
    ) {
      const command = substitutions[0] || "";
      if (/^\s*mktemp(?:\s|$)/i.test(command)) {
        const template = command
          .trim()
          .split(/\s+/)
          .slice(1)
          .find((word) => !word.startsWith("-"));
        scope.vars.set(name, template ? stripQuotes(template) : null);
      } else {
        scope.vars.set(name, null);
      }
      return;
    }
    if (substitutions.length || value.includes("$") || value.includes("`")) {
      scope.vars.set(name, null);
      return;
    }
    scope.vars.set(name, value);
  }

  private analyzeAssignment(
    assignment: Assignment,
    scope: Scope,
    standalone = false,
  ): void {
    this.rememberAssignment(assignment, scope);
    for (const substitution of assignment.word.substitutions) {
      this.add("proc.exec", "medio", "usa sustitución de comandos", {
        target: substitution.trim(),
        targetKind: "command",
      });
      this.analyzeText(substitution, { cwd: scope.cwd, depth: scope.depth + 1 });
    }
    const name = assignment.name.toUpperCase();
    if (name === "PATH") {
      const entries = assignment.value.split((scope.paths || this.paths).pathListSeparator);
      let sawEntry = false;
      for (const raw of entries) {
        let entry = stripPathExpansion(stripQuotes(raw.trim()));
        if (!entry) continue;
        if (entry === "$PATH" || entry === "${PATH}" || entry.toLowerCase() === "%path%") continue;
        sawEntry = true;
        const expansion = expandEnvPath(entry, { env: this.env, home: this.home });
        if (!expansion.ok) {
          if (expansion.reason === "secret") {
            this.add(
              "secrets.read",
              "crítico",
              `PATH incluye una variable de entorno sensible (${expansion.variable || "?"})`,
              {
                target: expansion.variable,
                targetKind: "environment",
              },
            );
            continue;
          }
          this.sawDynamic = true;
          this.add("unknown", "medio", "PATH contiene una ruta dinámica no verificable", {
            target: entry,
            targetKind: "toolchain",
          });
          continue;
        }
        entry = expansion.value;
        const resolved = (scope.paths || this.paths).isAbsolute(entry)
          ? entry
          : (scope.paths || this.paths).resolve(scope.cwd, entry);
        this.inspectPath(resolved, "toolchain", "PATH antepone una ruta de búsqueda de ejecutables", scope);
      }
      if (sawEntry) {
        this.objective(
          "toolchain",
          "Modificar el PATH del proceso",
          entries.filter((entry) => entry !== "$PATH" && entry !== "${PATH}"),
        );
      }
      return;
    }

    if (DANGEROUS_ENV.has(name)) {
      this.add("proc.exec", "alto", `define una variable de entorno que puede alterar el comando (${name})`, {
        target: name,
        targetKind: "environment",
      });
      this.add("system.config", "alto", "altera el entorno del comando", {
        target: name,
        targetKind: "environment",
      });
      this.deny(`la variable ${name} puede alterar o ejecutar otro programa`);
      return;
    }

    // Una asignación local suelta no exporta la variable al entorno de los
    // procesos hijos; se recuerda para resolver rutas sin bloquear por env.write.
    if (standalone) return;

    this.add("env.write", "bajo", `define una variable de entorno (${name})`, {
      target: name,
      targetKind: "environment",
    });
  }

  private analyzeRedirect(
    op: string,
    _fd: number | undefined,
    target: Word,
    scope: Scope,
  ): void {
    if (op === "<<" || op === "<<-") return; // el cuerpo se analiza aparte
    if (op === "<<<") return;
    if (op === ">&" || op === "<&") {
      if (/^\d+$/.test(target.text) || target.text === "-") return;
      this.inspectPath(target.text, "write", "redirección de salida", scope);
      this.hadWriteRedirect = true;
      return;
    }
    if (op === "<") {
      this.inspectPath(target.text, "read", "redirección de entrada", scope);
      return;
    }
    if (isNullDevicePath(target.text, scope.platform || this.platform)) return;
    this.hadWriteRedirect = true;
    this.inspectPath(target.text, op === "<>" ? "read" : "write", "redirección de salida", scope);
  }

  private applySpec(
    spec: CommandSpec,
    scope: Scope,
    args: Word[],
    assignments: Assignment[],
    redirects: import("../syntax/ast").Redirect[],
    base: string,
    setCwd: (cwd: string) => void,
  ): void {
    const parsed = parseArgs(args, spec.options, this.optionPrefixes(scope));
    const context = this.makeContext(
      base,
      args,
      assignments,
      redirects,
      scope,
      setCwd,
      parsed,
    );
    for (const capability of spec.baseCapabilities || []) {
      this.add(capability, spec.baseRisk || "medio", spec.summary, {
        target: base,
        targetKind: "command",
      });
    }
    if (spec.objective) this.objective(spec.objective, spec.summary);

    for (const option of parsed.options) {
      this.applyOption(option, spec, scope);
    }

    // Subcomando: primera palabra posicional, reutilizando el catálogo global.
    if (spec.subcommands && parsed.positionals.length) {
      const first = parsed.positionals[0]!;
      const sub = this.registry.resolveSubcommand(
        spec,
        first.word.text,
        scope.platform || this.platform,
        scope.dialect?.id,
      );
      if (sub) {
        this.applySpec(
          sub,
          scope,
          args.slice(first.index + 1),
          [],
          [],
          `${base} ${first.word.text}`,
          setCwd,
        );
        return;
      }
    }

    if (spec.delegate) {
      this.delegate(spec, args, scope);
      return;
    }

    if (spec.handler) {
      spec.handler(context);
      return;
    }

    this.applyPositionals(spec, parsed, scope);
  }

  private delegate(
    spec: CommandSpec,
    args: Word[],
    scope: Scope,
  ): void {
    const delegation = spec.delegate;
    if (!delegation) return;

    let index = 0;
    let seen = 0;
    while (index < args.length) {
      const word = args[index]!;
      const text = word.text;
      if (delegation.stopAt && text === delegation.stopAt) {
        index += 1;
        break;
      }
      if (delegation.skipAssignments && /^[A-Za-z_][A-Za-z0-9_]*=/.test(text)) {
        index += 1;
        continue;
      }
      if (delegation.skipOptions && text.startsWith("-") && text !== "-") {
        index += 1;
        if (delegation.optionsWithValue?.includes(text) && args[index]) index += 1;
        continue;
      }
      if (delegation.skipNumbers && (isNumericDuration(text) || /^\d+$/.test(text))) {
        index += 1;
        continue;
      }
      if (seen < (delegation.after || 0)) {
        seen += 1;
        index += 1;
        continue;
      }
      break;
    }

    const rest = args.slice(index);
    if (!rest.length) return;
    for (const capability of delegation.capabilities || []) {
      this.add(capability, delegation.severity || "medio", `delega en otro comando (${spec.id})`, {
        target: spec.id,
        targetKind: "command",
      });
    }
    const platform = delegation.platform
      ? normalizePlatform(delegation.platform)
      : scope.platform;
    const paths = delegation.platform ? pathSemanticsFor(platform) : scope.paths;
    const dialect = delegation.platform
      ? this.dialects.get(defaultDialectFor(platform))
      : scope.dialect;
    const delegatedScope: Scope = {
      cwd: scope.cwd,
      depth: scope.depth + 1,
      ...(platform ? { platform } : {}),
      ...(paths ? { paths } : {}),
      ...(dialect ? { dialect } : {}),
    };
    if (delegation.mode === "shell") {
      this.analyzeText(rest.map((word) => word.text).join(" "), delegatedScope);
    } else {
      this.analyzeNode(
        { type: "command", words: rest, assignments: [], redirects: [] },
        delegatedScope,
      );
    }
  }

  private applyOption(option: ParsedOption, spec: CommandSpec, scope: Scope): void {
    const sign = spec.options?.[option.name];
    if (!sign) return;
    for (const capability of sign.capabilities || []) {
      this.add(capability, sign.severity || "medio", `${spec.id} ${option.name}`, {
        target: option.name,
        targetKind: "command",
      });
    }
    if (sign.sensitive) {
      this.add("secrets.read", "crítico", `la opción ${option.name} contiene credenciales`, {
        target: option.name,
        targetKind: "environment",
      });
    }
    if (!sign.value || sign.value === "none") return;
    const value = option.valueWord?.text ?? option.valueText ?? "";
    if (!value) return;

    if ((sign.value === "path" || sign.value === "paths") && sign.effect) {
      for (const item of sign.value === "paths" ? value.split((scope.paths || this.paths).pathListSeparator) : [value]) {
        this.inspectPath(item, sign.effect, `valor de ${option.name}`, scope);
      }
      return;
    }
    if (sign.value === "url") {
      this.add("net.outbound", "medio", `acceso de red (${option.name})`, {
        target: value,
        targetKind: "url",
      });
      return;
    }
    if (sign.value === "package") {
      this.add("pkg.install", "medio", `paquete indicado en ${option.name}`, {
        target: value,
        targetKind: "registry",
      });
      return;
    }
    if (sign.value === "command") {
      this.add("proc.exec", "alto", `la opción ${option.name} ejecuta un comando`, {
        target: value,
        targetKind: "command",
      });
      this.analyzeText(value, { cwd: scope.cwd, depth: scope.depth + 1 });
      return;
    }
    if (sign.value === "expression") {
      this.analyzeExpression(value, sign.severity || "medio");
    }
  }

  private applyPositionals(spec: CommandSpec, parsed: ParsedArgs, scope: Scope): void {
    if (!spec.positional?.length) return;
    let index = 0;
    for (const rule of spec.positional) {
      const items = rule.consume === "rest" ? parsed.positionals.slice(index) : parsed.positionals.slice(index, index + 1);
      for (const item of items) {
        this.applyRole(rule.role, rule.effect, item.word, scope);
      }
      index += items.length;
      if (rule.consume === "rest") break;
    }
  }

  private applyRole(
    role: NonNullable<CommandSpec["positional"]>[number]["role"],
    effect: "read" | "write" | "delete" | "meta" | undefined,
    word: Word,
    scope: Scope,
  ): void {
    switch (role) {
      case "path":
      case "paths":
        this.inspectPath(word.text, effect || "read", "ruta indicada por el comando", scope);
        break;
      case "url":
        this.add("net.outbound", "medio", "acceso de red", {
          target: word.text,
          targetKind: "url",
        });
        break;
      case "package":
        this.add("pkg.install", "medio", "instala o publica un paquete", {
          target: word.text,
          targetKind: "registry",
        });
        break;
      case "projectScript":
        this.add("tests", "medio", `ejecuta un script del proyecto (${word.text})`, {
          target: word.text,
          targetKind: "command",
        });
        this.objective("tests", `Ejecutar el script «${word.text}» del proyecto`, [word.text]);
        break;
      case "pattern":
      case "ref":
      case "number":
      case "text":
        break;
    }
  }

  private analyzeExpression(value: string, severity: RiskLevel): void {
    if (/\b(?:os\.system|subprocess|child_process|exec\s*\(|eval\s*\(|rm\s+-rf|unlink|remove|fs\.rm|process\.exit)\b/i.test(value)) {
      this.add("proc.exec", "crítico", "el código contiene operaciones destructivas", {
        target: value.slice(0, 160),
        targetKind: "command",
      });
      this.add("proc.inline", "crítico", "el código contiene operaciones destructivas", {
        target: value.slice(0, 160),
        targetKind: "command",
      });
      this.deny("el código contiene operaciones destructivas");
    } else if (severity === "alto" || severity === "crítico") {
      this.add("proc.exec", severity, "ejecuta una expresión", {
        target: value.slice(0, 160),
        targetKind: "command",
      });
      this.add("proc.inline", severity, "ejecuta una expresión inline", {
        target: value.slice(0, 160),
        targetKind: "command",
      });
    }
  }

  private makeContext(
    base: string,
    args: Word[],
    assignments: Assignment[],
    redirects: import("../syntax/ast").Redirect[],
    scope: Scope,
    setCwd: (cwd: string) => void,
    parsedArgs?: ParsedArgs,
  ): CommandContext {
    const parsed = parsedArgs ?? parseArgs(args, {}, this.optionPrefixes(scope));
    return {
      base,
      args,
      assignments,
      redirects,
      cwd: scope.cwd,
      workspaceRoot: this.workspaceRoot,
      safeRoots: this.safeRoots,
      toolchainRoots: this.toolchainRoots,
      projectScripts: this.projectScripts,
      projectScriptsKnown: this.projectScriptsKnown,
      platform: scope.platform || this.platform,
      dialect: scope.dialect?.id || "posix",
      depth: scope.depth,
      paths: scope.paths || pathSemanticsFor(scope.platform || this.platform),
      canUseHostFs:
        normalizePlatform(scope.platform || this.platform) === normalizePlatform(process.platform),
      add: (capability, severity, reason, extra) => this.add(capability, severity, reason, extra),
      deny: (reason) => this.deny(reason),
      objective: (kind, summary, targets = []) => this.objective(kind, summary, targets),
      inspectPath: (value, effect, reason) => this.inspectPath(value, effect, reason, scope),
      expandPath: (value) => {
        const resolved = this.resolveScopeVariables(value, scope);
        return expandEnvPath(resolved ?? value, { env: this.env, home: this.home });
      },
      resolveVariables: (value) => this.resolveScopeVariables(value, scope),
      chdir: (target) => setCwd(target),
      analyzeWords: (words) =>
        this.analyzeNode(
          { type: "command", words, assignments: [], redirects: [] },
          {
            cwd: scope.cwd,
            depth: scope.depth + 1,
            ...(scope.dialect ? { dialect: scope.dialect } : {}),
            ...(scope.platform ? { platform: scope.platform } : {}),
            ...(scope.paths ? { paths: scope.paths } : {}),
          },
        ),
      analyzeWordsAs: (platform, words) => {
        const normalized = normalizePlatform(platform);
        const selected = this.dialects.get(defaultDialectFor(normalized));
        this.analyzeNode(
          { type: "command", words, assignments: [], redirects: [] },
          {
            cwd: scope.cwd,
            depth: scope.depth + 1,
            platform: normalized,
            paths: pathSemanticsFor(normalized),
            ...(selected ? { dialect: selected } : {}),
          },
        );
      },
      analyzeText: (text) =>
        this.analyzeText(text, {
          cwd: scope.cwd,
          depth: scope.depth + 1,
          ...(scope.dialect ? { dialect: scope.dialect } : {}),
          ...(scope.platform ? { platform: scope.platform } : {}),
          ...(scope.paths ? { paths: scope.paths } : {}),
        }),
      analyzePlatform: (platform, text) => {
        const normalized = normalizePlatform(platform);
        const selected = this.dialects.get(defaultDialectFor(normalized));
        this.analyzeText(
          text,
          {
            cwd: scope.cwd,
            depth: scope.depth + 1,
            platform: normalized,
            paths: pathSemanticsFor(normalized),
            ...(selected ? { dialect: selected } : {}),
          },
          selected,
        );
      },
      analyzeDialect: (dialect, text) => {
        const selected = this.dialects.get(dialect);
        this.analyzeText(
          text,
          {
            cwd: scope.cwd,
            depth: scope.depth + 1,
            ...(scope.platform ? { platform: scope.platform } : {}),
            ...(scope.paths ? { paths: scope.paths } : {}),
            ...(selected ? { dialect: selected } : {}),
          },
          selected,
        );
      },
      analyzeCode: (language, code) => this.analyzeCode(language, code, scope),
      analyzeAssignment: (assignment) => this.analyzeAssignment(assignment, scope),
      optionValue: (names, options = {}) => {
        for (const name of names) {
          const inline = args.find((word) => word.text.startsWith(`${name}=`));
          if (inline && options.inline !== false) return inline.text.slice(name.length + 1);
          const index = args.findIndex((word) => word.text === name);
          if (index >= 0 && args[index + 1]) return args[index + 1]!.text;
        }
        const equals = args.find((word) => word.text.startsWith("--") && word.text.includes("="));
        if (equals) return equals.text.slice(equals.text.indexOf("=") + 1);
        return undefined;
      },
      hasFlag: (names) =>
        parsed.options.some((option) => names.includes(option.name)) ||
        args.some((word) => names.includes(word.text)),
      positionals: () =>
        parsed.positionals.filter((item) => !item.word.text.startsWith("-")).map((item) => item.word),
      noteUnparsed: (value) => this.unparsed.push(value),
    };
  }

  private analyzeCodeBody(interpreter: string, code: string, scope: Scope): void {
    const base = String(interpreter || "").toLowerCase();
    if (["node", "nodejs", "deno", "bun"].includes(base)) {
      this.analyzeCode("js", code, scope, base);
      return;
    }
    if (["python", "python3"].includes(base)) {
      this.analyzeCode("python", code, scope, base);
      return;
    }
    this.analyzeCode("generic", code, scope, base);
  }

  private analyzeCode(
    language: "js" | "python" | "generic",
    code: string,
    scope: Scope,
    interpreter = "",
  ): void {
    if (!code.trim()) return;
    // El código inline se distingue de ejecutar un script del workspace: no se
    // puede revisar antes de ejecutarlo y solo debe autoaprobarse si la
    // política lo permite explícitamente.
    this.add("proc.inline", "medio", `ejecuta código inline (${interpreter || "intérprete"})`);
    if (language === "generic") {
      this.analyzeGenericInline(code, interpreter);
      return;
    }
    const masked = maskCodeLiterals(code, language);
    const destructive =
      /\b(?:rm\s+-rf\s+\/|mkfs\.|dd\s+if=.*of=\/dev\/|shutil\.rmtree\s*\(\s*['"]\/|fs\.rmSync\s*\(\s*['"]\/(?:etc|usr|bin|home|root|var)\b)/i.test(
        masked,
      );
    if (destructive) {
      this.add("fs.delete", "crítico", "el código inline contiene una operación destructiva", {
        target: code.slice(0, 160),
        targetKind: "command",
      });
      this.deny("el código inline contiene operaciones destructivas");
    }

    const variables = language === "js" ? this.jsStringVariables(code) : this.pythonStringVariables(code);
    if (language === "js") {
      this.analyzeJavaScript(code, variables, scope, masked);
    } else {
      this.analyzePython(code, variables, scope, masked);
    }
    this.analyzeInlineShellCalls(language, code, variables, scope);
  }

  private analyzeGenericInline(code: string, interpreter: string): void {
    const masked = maskCodeLiterals(code, "generic");
    if (
      /\b(?:os\.system|subprocess|child_process|exec\s*\(|eval\s*\(|rm\s+-rf|unlink|remove|fs\.rm|process\.exit)\b/i.test(
        masked,
      )
    ) {
      this.add("proc.exec", "crítico", "el código inline contiene operaciones destructivas", {
        target: code.slice(0, 160),
        targetKind: "command",
      });
      this.add("proc.inline", "crítico", "el código inline contiene operaciones destructivas", {
        target: code.slice(0, 160),
        targetKind: "command",
      });
      this.deny("el código inline contiene operaciones destructivas");
      return;
    }
    this.add("proc.exec", "medio", `ejecuta código inline (${interpreter || "intérprete"})`);
  }

  private jsStringVariables(code: string): Map<string, string> {
    const variables = new Map<string, string>();
    const pattern =
      /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(['"`])([\s\S]*?)\2/g;
    for (const match of code.matchAll(pattern)) {
      if (match[3]!.includes("${")) continue;
      variables.set(match[1]!, match[3]!);
    }
    return variables;
  }

  private pythonStringVariables(code: string): Map<string, string> {
    const variables = new Map<string, string>();
    const pattern = /\b([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(['"])([^'"]*)\2/g;
    for (const match of code.matchAll(pattern)) {
      if (/[{}%]/.test(match[3]!)) continue;
      variables.set(match[1]!, match[3]!);
    }
    return variables;
  }

  private analyzeJavaScript(
    code: string,
    variables: Map<string, string>,
    scope: Scope,
    masked: string = maskCodeLiterals(code, "js"),
  ): void {
    if (/\b(?:child_process|execSync|execFileSync|spawnSync|spawn\s*\(|fork\s*\(|new\s+Function|eval\s*\()/.test(masked)) {
      this.add("proc.exec", "alto", "el código inline ejecuta comandos o evalúa código", {
        target: code.slice(0, 160),
        targetKind: "command",
      });
    }
    if (/\b(?:fetch\s*\(|axios|https?\.(?:request|get)\s*\(|net\.connect|WebSocket)\b/.test(masked)) {
      this.add("net.outbound", "medio", "el código inline accede a la red", {
        target: code.slice(0, 160),
        targetKind: "command",
      });
    }
    if (/\bprocess\.env\b/.test(masked)) {
      this.add("env.read", "bajo", "el código inline lee variables de entorno");
    }

    const writeMethods = new Set([
      "writeFileSync",
      "writeFile",
      "appendFileSync",
      "appendFile",
      "createWriteStream",
      "mkdirSync",
      "mkdir",
      "rmSync",
      "rm",
      "unlinkSync",
      "unlink",
      "renameSync",
      "rename",
      "copyFileSync",
      "copyFile",
      "cpSync",
      "cp",
    ]);
    const readMethods = new Set([
      "readFileSync",
      "readFile",
      "createReadStream",
      "readdirSync",
      "readdir",
      "statSync",
      "existsSync",
      "accessSync",
    ]);
    const methodPattern = /\b(?:fs\s*\.\s*)?([A-Za-z_$][\w$]*)\s*\(/g;
    const writePaths: string[] = [];
    let dynamicWrite = false;
    for (const match of masked.matchAll(methodPattern)) {
      const method = match[1]!;
      if (!writeMethods.has(method) && !readMethods.has(method)) continue;
      const argumentsList = this.callArguments(code, match.index! + match[0].length - 1);
      if (!argumentsList.length) continue;
      const first = this.resolveCodePath(argumentsList[0]!, variables, scope.paths || this.paths);
      if (method === "rmSync" || method === "rm" || method === "unlinkSync" || method === "unlink") {
        if (first) {
          this.inspectPath(first, "delete", `borrado en código inline (${method})`, scope);
        } else {
          dynamicWrite = true;
        }
        continue;
      }
      if (method === "renameSync" || method === "rename" || method === "copyFileSync" || method === "copyFile" || method === "cpSync" || method === "cp") {
        if (first) this.inspectPath(first, "read", `origen en código inline (${method})`, scope);
        const destination = argumentsList[1] ? this.resolveCodePath(argumentsList[1], variables, scope.paths || this.paths) : null;
        if (destination) {
          this.inspectPath(destination, "write", `destino en código inline (${method})`, scope);
          writePaths.push(destination);
        } else {
          dynamicWrite = true;
        }
        continue;
      }
      if (writeMethods.has(method)) {
        if (first) {
          this.inspectPath(first, "write", `escritura en código inline (${method})`, scope);
          writePaths.push(first);
        } else {
          dynamicWrite = true;
        }
        continue;
      }
      if (first) {
        this.inspectPath(first, "read", `lectura en código inline (${method})`, scope);
      }
    }

    // APIs de runtime que no pasan por `fs`.
    for (const match of masked.matchAll(/\b(?:Deno\.writeTextFile|Deno\.writeFile|Bun\.write)\s*\(/g)) {
      const args = this.callArguments(code, match.index! + match[0].length - 1);
      const target = args[0] ? this.resolveCodePath(args[0], variables, scope.paths || this.paths) : null;
      if (target) {
        this.inspectPath(target, "write", "escritura en código inline", scope);
        writePaths.push(target);
      } else {
        dynamicWrite = true;
      }
    }

    if (writePaths.length) {
      this.objective("write", "Modificar archivos desde código inline", [...new Set(writePaths)].slice(0, 4));
    }
    if (dynamicWrite) {
      this.add("unknown", "medio", "el código inline usa una ruta de escritura dinámica no verificable");
    }
  }

  private analyzePython(
    code: string,
    variables: Map<string, string>,
    scope: Scope,
    masked: string = maskCodeLiterals(code, "python"),
  ): void {
    if (/\b(?:subprocess\.|os\.system\s*\(|os\.popen\s*\(|exec\s*\(|eval\s*\()/.test(masked)) {
      this.add("proc.exec", "alto", "el código inline ejecuta comandos o evalúa código", {
        target: code.slice(0, 160),
        targetKind: "command",
      });
    }
    if (/\b(?:requests\.|urllib|http\.client|socket\.|aiohttp)\b/.test(masked)) {
      this.add("net.outbound", "medio", "el código inline accede a la red", {
        target: code.slice(0, 160),
        targetKind: "command",
      });
    }
    if (/\bos\.environ\b/.test(masked)) {
      this.add("env.read", "bajo", "el código inline lee variables de entorno");
    }

    const writePaths: string[] = [];
    let dynamicWrite = false;
    for (const match of masked.matchAll(/\bopen\s*\(/g)) {
      const args = this.callArguments(code, match.index! + match[0].length - 1);
      const target = args[0] ? this.resolveCodePath(args[0], variables, scope.paths || this.paths) : null;
      const mode = args[1] ? this.resolveCodePath(args[1], variables, scope.paths || this.paths) : "r";
      const writing = Boolean(mode && /[wax+]/.test(mode));
      if (writing) {
        if (target) {
          this.inspectPath(target, "write", "escritura en código inline (open)", scope);
          writePaths.push(target);
        } else {
          dynamicWrite = true;
        }
      } else if (target) {
        this.inspectPath(target, "read", "lectura en código inline (open)", scope);
      }
    }
    for (const match of code.matchAll(/\bPath\s*\(\s*(['"])([^'"]+)\1\s*\)\s*\.(?:write_text|write_bytes)\s*\(/g)) {
      this.inspectPath(match[2]!, "write", "escritura en código inline (Path)", scope);
      writePaths.push(match[2]!);
    }
    for (const match of code.matchAll(/\b(?:os\.remove|os\.unlink|os\.rmdir|shutil\.rmtree)\s*\(\s*(['"])([^'"]+)\1/g)) {
      this.inspectPath(match[2]!, "delete", "borrado en código inline", scope);
    }
    for (const match of code.matchAll(/\bshutil\.(?:copy|copy2|copyfile|move)\s*\(\s*(['"])([^'"]+)\1\s*,\s*(['"])([^'"]+)\3/g)) {
      this.inspectPath(match[2]!, "read", "origen en código inline (shutil)", scope);
      this.inspectPath(match[4]!, "write", "destino en código inline (shutil)", scope);
      writePaths.push(match[4]!);
    }
    if (writePaths.length) {
      this.objective("write", "Modificar archivos desde código inline", [...new Set(writePaths)].slice(0, 4));
    }
    if (dynamicWrite) {
      this.add("unknown", "medio", "el código inline usa una ruta de escritura dinámica no verificable");
    }
  }

  /**
   * Analiza las cadenas que se pasan a APIs de ejecución. Así un
   * `execSync("rm -rf /")` sigue siendo destructivo aunque sus literales se
   * hayan enmascarado para no confundir datos con código.
   */
  private analyzeInlineShellCalls(
    language: "js" | "python",
    code: string,
    variables: Map<string, string>,
    scope: Scope,
  ): void {
    const patterns =
      language === "js"
        ? [
            /\b(?:exec|execSync|spawn|spawnSync|execFile|execFileSync)\s*\(/g,
          ]
        : [
            /\b(?:os\.system|os\.popen)\s*\(/g,
            /\bsubprocess\.(?:run|call|Popen|check_output|check_call)\s*\(/g,
          ];
    for (const pattern of patterns) {
      for (const match of code.matchAll(pattern)) {
        const args = this.callArguments(code, match.index! + match[0].length - 1);
        if (!args.length) continue;
        const executable = this.resolveCommandExpression(args[0]!, variables);
        if (!executable) {
          this.add("unknown", "medio", "ejecuta un comando dinámico en código inline", {
            target: match[0].replace(/\s+\($/, ""),
            targetKind: "command",
          });
          continue;
        }
        let command = executable;
        const rest = args[1];
        if (rest) {
          const list = this.resolveCommandList(rest, variables);
          if (list !== null) command = [executable, ...list].join(" ");
        }
        if (command.trim()) {
          this.analyzeText(command, {
            cwd: scope.cwd,
            depth: scope.depth + 1,
          });
        }
      }
    }
  }

  private resolveCommandExpression(expression: string, variables: Map<string, string>): string | null {
    let text = String(expression || "").trim();
    if (!text) return null;
    while (text.startsWith("(") && text.endsWith(")")) text = text.slice(1, -1).trim();
    const literal = text.match(/^(['"`])([\s\S]*)\1$/);
    if (literal) {
      if (literal[2]!.includes("${")) return null;
      return literal[2]!;
    }
    if (/^[A-Za-z_$][\w$]*$/.test(text) && variables.has(text)) return variables.get(text) || null;
    const list = this.resolveCommandList(text, variables);
    return list ? list.join(" ") : null;
  }

  private resolveCommandList(expression: string, variables: Map<string, string>): string[] | null {
    const text = String(expression || "").trim();
    if (!text.startsWith("[") || !text.endsWith("]")) return null;
    const open = text.indexOf("[");
    const items = this.callArguments(text, open);
    const values: string[] = [];
    for (const item of items) {
      const value = this.resolveCommandExpression(item, variables);
      if (value === null) return null;
      values.push(value);
    }
    return values;
  }

  /** Extrae los argumentos de nivel superior de una llamada cuyo `(` está en `open`. */
  private callArguments(code: string, open: number): string[] {
    const args: string[] = [];
    let current = "";
    let depth = 0;
    let quote = "";
    for (let index = open; index < code.length; index++) {
      const char = code[index];
      if (quote) {
        current += char;
        if (char === quote && code[index - 1] !== "\\") quote = "";
        continue;
      }
      if (char === "'" || char === '"' || char === "`") {
        quote = char;
        current += char;
        continue;
      }
      if (char === "(" || char === "[" || char === "{") {
        depth += 1;
        if (depth > 1) current += char;
        continue;
      }
      if (char === ")" || char === "]" || char === "}") {
        depth -= 1;
        if (depth === 0) {
          if (current.trim()) args.push(current.trim());
          return args;
        }
        current += char;
        continue;
      }
      if (char === "," && depth === 1) {
        args.push(current.trim());
        current = "";
        continue;
      }
      if (depth >= 1) current += char;
    }
    if (current.trim()) args.push(current.trim());
    return args;
  }

  /** Resuelve una expresión JS/Python sencilla a una ruta literal. */
  private resolveCodePath(
    expression: string,
    variables: Map<string, string>,
    paths: PathSemantics = this.paths,
  ): string | null {
    let text = String(expression || "").trim();
    if (!text) return null;
    while (text.startsWith("(") && text.endsWith(")")) text = text.slice(1, -1).trim();
    const literal = text.match(/^(['"])([\s\S]*)\1$/);
    if (literal) return literal[2]!.includes("${") ? null : literal[2]!;
    const template = text.match(/^`([^`]*)`$/);
    if (template) return template[1]!.includes("${") ? null : template[1]!;
    if (/^[A-Za-z_$][\w$]*$/.test(text) && variables.has(text)) return variables.get(text) || null;
    const join = text.match(/^path\.join\s*\(([\s\S]*)\)$/);
    if (join) {
      const parts = this.callArguments(`path.join(${join[1]!})`, "path.join".length);
      const values = parts.map((part) => this.resolveCodePath(part, variables, paths));
      if (values.length && values.every((value): value is string => value !== null)) {
        return paths.join(...values);
      }
    }
    return null;
  }

  private inspectPath(
    value: string,
    effect: "read" | "write" | "delete" | "meta" | "toolchain",
    reason: string,
    scope: Scope,
  ): void {
    const paths = scope.paths || this.paths;
    let text = stripQuotes(value);
    if (!text) return;
    const resolvedVariables = this.resolveScopeVariables(text, scope);
    if (resolvedVariables !== null) text = resolvedVariables;
    if (!text) return;
    if (isNullDevicePath(text, scope.platform || this.platform)) return;

    if (isSecretPath(text)) {
      this.inspectSecretPath(text, effect, reason, scope);
      return;
    }

    if (isDynamicValue(text, scope.dialect?.id)) {
      const expansion = expandEnvPath(text, { env: this.env, home: this.home });
      if (expansion.ok) {
        text = expansion.value;
        if (isSecretPath(text)) {
          this.inspectSecretPath(text, effect, reason, scope);
          return;
        }
      } else if (expansion.reason === "secret") {
        this.add(
          "secrets.read",
          "crítico",
          `${reason}: variable de entorno sensible (${expansion.variable || "?"})`,
          {
            target: expansion.variable,
            targetKind: "environment",
          },
        );
        return;
      } else {
        this.sawDynamic = true;
        this.add("unknown", "medio", `${reason}: ruta dinámica no verificable`, {
          target: text,
          targetKind: "file",
        });
        if (effect !== "toolchain") this.addForEffect(text, effect, "medio");
        return;
      }
    }

    if (effect === "toolchain") {
      const containment = containmentOf(text, {
        workspaceRoot: this.workspaceRoot,
        safeRoots: this.safeRoots,
        toolchainRoots: this.toolchainRoots,
        cache: this.containmentCache,
      }, paths);
      const trusted = containment.insideWorkspace || containment.insideSafeRoot || containment.insideToolchainRoot;
      // Un PATH dentro de workspace/safeRoots/toolchain no añade capacidad: es
      // una ruta de búsqueda permitida. Una ruta no declarada sí exige revisión.
      if (!trusted) {
        this.add(
          "env.path",
          "medio",
          `PATH antepone una ruta de toolchain no declarada (${text})`,
          {
            target: text,
            targetKind: "toolchain",
            trusted: false,
          },
        );
      }
      return;
    }

    if (isWildcardValue(text)) {
      this.sawGlob = true;
      this.add(
        "unknown",
        effect === "read" ? "medio" : "alto",
        `${reason}: comodines`,
        { target: text, targetKind: "file" },
      );
      this.addForEffect(text, effect, "medio");
      return;
    }

    const aliasAbsolute = paths.aliases(text).some((item) => paths.isAbsolute(item));
    const containmentTarget =
      text.startsWith("~") || aliasAbsolute
        ? text
        : paths.resolve(scope.cwd, text);
    const containment = containmentOf(
      containmentTarget,
      {
        workspaceRoot: this.workspaceRoot,
        safeRoots: this.safeRoots,
        toolchainRoots: this.toolchainRoots,
        cache: this.containmentCache,
      },
      paths,
    );
    if (containment.outside) {
      const severity: RiskLevel = effect === "read" ? "medio" : "crítico";
      this.add("outside.workspace", severity, `${reason}: fuera del workspace (${text})`, {
        target: text,
        targetKind: "file",
      });
      if (effect !== "read") {
        this.outsideWrite = true;
        this.deny(`${reason}: escritura fuera del workspace y las rutas seguras (${text})`);
      } else {
        this.resourceOutsideRead = true;
      }
    }
    this.addForEffect(text, effect, "bajo");
  }

  private inspectSecretPath(
    text: string,
    effect: "read" | "write" | "delete" | "meta" | "toolchain",
    reason: string,
    scope: Scope,
  ): void {
    const paths = scope.paths || this.paths;
    this.add("secrets.read", "crítico", `${reason}: ruta sensible (${text})`, {
      target: text,
      targetKind: "file",
    });
    const secretContainment = containmentOf(text, {
      workspaceRoot: this.workspaceRoot,
      safeRoots: this.safeRoots,
      toolchainRoots: this.toolchainRoots,
      cache: this.containmentCache,
    }, paths);
    if (secretContainment.outside) {
      this.add("outside.workspace", "crítico", `${reason}: ruta sensible fuera del workspace (${text})`, {
        target: text,
        targetKind: "file",
      });
    }
    if (effect !== "toolchain") this.addForEffect(text, effect, "bajo");
  }

  private addForEffect(
    text: string,
    effect: "read" | "write" | "delete" | "meta",
    severity: RiskLevel,
  ): void {
    switch (effect) {
      case "read":
        this.add("fs.read", severity, `lectura (${text})`, { target: text, targetKind: "file" });
        break;
      case "write":
        this.add("fs.write", severity === "bajo" ? "medio" : severity, `escritura (${text})`, {
          target: text,
          targetKind: "file",
        });
        break;
      case "delete":
        this.add("fs.delete", severity === "bajo" ? "medio" : severity, `borrado (${text})`, {
          target: text,
          targetKind: "file",
        });
        break;
      case "meta":
        this.add("fs.meta", severity === "bajo" ? "medio" : severity, `metadatos (${text})`, {
          target: text,
          targetKind: "file",
        });
        break;
    }
  }

  private add(
    capability: Capability,
    severity: RiskLevel,
    reason: string,
    extra: {
      target?: string;
      targetKind?: TargetKind;
      trusted?: boolean;
    } = {},
  ): void {
    this.capabilities.add(capability);
    this.risk = maxRisk(this.risk, severity);
    const duplicate = this.findings.some(
      (finding) =>
        finding.capability === capability &&
        finding.reason === reason &&
        finding.target === extra.target,
    );
    if (!duplicate) {
      const classified = classifyReason(capability, reason, extra.target);
      this.findings.push({
        capability,
        severity,
        reason,
        code: classified.code,
        params: classified.params,
        target: extra.target,
        targetKind: extra.targetKind,
        trusted: extra.trusted,
      });
      this.reasons.push(reason);
      this.reasonCodesByText.set(reason, classified.code);
    }
  }

  private objective(kind: ObjectiveKind, summary: string, targets: string[] = []): void {
    const duplicate = this.objectives.some(
      (objective) => objective.kind === kind && objective.summary === summary,
    );
    if (!duplicate) this.objectives.push({ kind, summary, targets });
  }

  private deny(reason: string): void {
    this.denyRequested = true;
    this.denyReason = this.denyReason || reason;
    if (!this.denyCode) {
      const classified = classifyReason("unknown", reason);
      this.denyCode = classified.code === "unknown" ? "command.denied" : classified.code;
      this.denyParams = { detail: reason };
    }
    this.risk = "crítico";
  }

  private hasCapability(capability: Capability): boolean {
    return this.capabilities.has(capability);
  }

  private optionPrefixes(scope: Scope): string[] {
    return scope.dialect?.id === "cmd" ? ["-", "--", "/"] : ["-", "--"];
  }

  private basename(value: string, paths: PathSemantics = this.paths): string {
    const text = stripQuotes(value);
    return paths.basename(text).toLowerCase();
  }

  private isExplicitPath(value: string): boolean {
    const text = stripQuotes(value);
    return (
      text.startsWith("./") ||
      text.startsWith("../") ||
      text.startsWith("/") ||
      text.startsWith("\\") ||
      text.startsWith("~") ||
      /^[A-Za-z]:/.test(text) ||
      /^\\\\/.test(text) ||
      /[\\/]/.test(text)
    );
  }

  private isOutside(value: string, cwd = this.cwdStart, paths: PathSemantics = this.paths): boolean {
    const aliasAbsolute = paths.aliases(value).some((item) => paths.isAbsolute(item));
    const target =
      value.startsWith("~") || aliasAbsolute
        ? value
        : paths.resolve(cwd, value);
    return containmentOf(target, {
      workspaceRoot: this.workspaceRoot,
      safeRoots: this.safeRoots,
      toolchainRoots: this.toolchainRoots,
      cache: this.containmentCache,
    }, paths).outside;
  }

  private finalize(): AnalysisResult {
    if (this.unparsed.length) {
      this.add("unknown", "medio", "el comando tiene regiones no interpretables");
    }
    if (!this.capabilities.size) {
      this.add("unknown", "medio", "no se pudo determinar ninguna capacidad");
    }

    const capabilities = [...this.capabilities];
    let verdict: Verdict = "review";
    let reason = this.denyReason;
    let reasonCode: ReasonCode | undefined;
    let reasonParams: ReasonParams | undefined;

    if (this.denyRequested) {
      verdict = "deny";
      reason = this.denyReason || "la solicitud contiene una operación destructiva o no verificable";
      reasonCode = this.denyCode || "command.denied";
      reasonParams = this.denyParams || { detail: reason };
    } else if (this.capabilities.has("secrets.read")) {
      verdict = "deny";
      reason = "la solicitud afecta a una ruta o credencial sensible";
      reasonCode = "secrets.read";
      reasonParams = { detail: reason };
    } else if (this.capabilities.has("proc.privileged") || this.capabilities.has("disk.destroy") || this.capabilities.has("system.power")) {
      verdict = "deny";
      reason = "la solicitud requiere privilegios o afecta al sistema";
      reasonCode = this.capabilities.has("proc.privileged")
        ? "proc.privileged"
        : this.capabilities.has("disk.destroy")
          ? "disk.destroy"
          : "system.power";
      reasonParams = { detail: reason };
    } else if (
      this.outsideWrite ||
      (this.resourceOutsideRead && this.request.action === "read")
    ) {
      verdict = "deny";
      reason = "la solicitud escribe o lee fuera del workspace y las rutas seguras";
      reasonCode = "outside.workspace";
      reasonParams = { detail: reason };
    } else if (this.capabilities.has("unknown")) {
      verdict = "review";
    } else if (this.capabilities.has("outside.workspace")) {
      verdict = "review";
    } else if (this.capabilities.has("fs.delete") || this.capabilities.has("fs.meta")) {
      verdict = "review";
    } else if (this.capabilities.has("fs.write") || this.hadWriteRedirect) {
      verdict = "review";
    } else if (
      this.capabilities.has("proc.exec") ||
      this.capabilities.has("tests") ||
      this.capabilities.has("runtime") ||
      this.capabilities.has("pkg.install") ||
      this.capabilities.has("pkg.publish") ||
      this.capabilities.has("net.outbound") ||
      this.capabilities.has("net.listen") ||
      this.capabilities.has("system.config") ||
      this.capabilities.has("env.path") ||
      this.capabilities.has("env.write") ||
      this.capabilities.has("git.write")
    ) {
      verdict = "review";
    } else if (
      this.capabilities.has("fs.read") &&
      !this.compound &&
      !this.sawDynamic &&
      !this.sawGlob
    ) {
      verdict = "allow";
    }

    if (!reason) {
      const priority: Capability[] = [
        "secrets.read",
        "outside.workspace",
        "unknown",
        "proc.privileged",
        "disk.destroy",
        "system.power",
        "fs.delete",
        "fs.write",
        "env.path",
        "tests",
      ];
      const ordered = priority
        .map((capability) => this.findings.find((item) => item.capability === capability))
        .filter(Boolean) as Finding[];
      if (verdict === "allow") {
        reason = "comando de solo lectura dentro del workspace";
        reasonCode = "command.allow";
        reasonParams = { detail: reason };
      } else if (ordered.length) {
        reason = [...new Set(ordered.map((finding) => finding.reason))].slice(0, 2).join("; ");
        reasonCode = ordered[0]!.code;
        reasonParams = { ...(ordered[0]!.params || {}), detail: reason };
      } else if (this.capabilities.has("fs.read")) {
        reason = "lectura o análisis que requiere revisión";
        reasonCode = "fs.read";
        reasonParams = { detail: reason };
      } else {
        reason = this.findings[0]?.reason || "la solicitud requiere revisión manual";
        reasonCode = this.findings[0]?.code || "command.review";
        reasonParams = { ...(this.findings[0]?.params || {}), detail: reason };
      }
    }
    if (!reasonCode) {
      const classified = classifyReason("unknown", reason);
      reasonCode = classified.code === "unknown" ? "command.review" : classified.code;
      reasonParams = { detail: reason };
    }

    if (verdict === "allow") this.risk = "bajo";
    else if (this.risk === "bajo") this.risk = "medio";

    const primaryDialect = this.selectionCaptured
      ? this.primaryDialect
      : defaultDialectFor(this.platform);
    const dialectScore = this.selectionCaptured ? this.dialectScore : 0;
    const dialectReason = this.selectionCaptured
      ? this.dialectReason
      : "no hay comando de shell que requiera dialecto";
    const coverage = this.unparsed.length ? 0 : 1;
    const candidates = [
      { id: primaryDialect, score: dialectScore, reason: dialectReason },
      ...this.dialectAlternatives.filter((item) => item.id !== primaryDialect),
    ];
    const signals = [...new Set(this.reasons)];
    const signalCodes = signals.map(
      (item) => this.reasonCodesByText.get(item) || "unknown",
    );

    return {
      capabilities,
      findings: this.findings,
      objectives: this.objectives,
      risk: this.risk,
      verdict,
      recommendation: {
        decision: verdict,
        reason,
        signals,
        signalCodes,
        code: reasonCode,
        params: reasonParams,
      },
      reasons: signals,
      reasonCodes: signalCodes,
      unparsed: [...new Set(this.unparsed)],
      dialect: primaryDialect,
      dialects: this.selectedDialects.size ? [...this.selectedDialects] : [primaryDialect],
      platform: this.platform,
      cwd: this.cwdStart,
      selection: {
        platform: this.platform,
        platformScore: isKnownPlatform(this.platform) ? 1 : 0.25,
        dialect: primaryDialect,
        dialectScore,
        candidates,
        ambiguous: this.dialectAmbiguous,
        coverage,
        reason: coverage
          ? dialectReason
          : `${dialectReason}; quedan regiones sin interpretar`,
      },
    };
  }
}

export function analyze(
  request: AnalysisRequest,
  dependencies?: Partial<AnalysisDependencies>,
): AnalysisResult {
  return new Analyzer(request, dependencies).run();
}
