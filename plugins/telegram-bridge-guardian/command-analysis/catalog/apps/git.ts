/*
 * Git: lecturas, escrituras, red y operaciones destructivas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { CommandSpec } from "../../registry/types";
import type { Word } from "../../syntax/ast";
import { hasFlag, optionText } from "../util";

const READ_SUBCOMMANDS = new Set([
  "status",
  "diff",
  "log",
  "show",
  "describe",
  "blame",
  "shortlog",
  "rev-parse",
  "rev-list",
  "ls-files",
  "ls-tree",
  "cat-file",
  "show-ref",
  "for-each-ref",
  "whatchanged",
  "branch",
  "remote",
  "check-ignore",
  "check-attr",
  "check-ref-format",
  "merge-base",
  "name-rev",
  "diff-tree",
  "diff-index",
  "diff-files",
  "count-objects",
  "verify-commit",
  "verify-tag",
  "grep",
]);

const WRITE_SUBCOMMANDS = new Set([
  "add",
  "commit",
  "push",
  "pull",
  "fetch",
  "merge",
  "rebase",
  "reset",
  "clean",
  "checkout",
  "switch",
  "restore",
  "stash",
  "cherry-pick",
  "revert",
  "rm",
  "mv",
  "submodule",
  "init",
  "clone",
  "apply",
  "am",
  "filter-branch",
  "reflog",
  "worktree",
  "notes",
  "gc",
  "prune",
]);

const GLOBAL_OPTIONS_WITH_VALUE = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--exec-path",
  "--config-env",
]);

function subcommand(args: Word[]): { name: string; rest: Word[] } {
  let index = 0;
  while (index < args.length) {
    const text = args[index]?.text ?? "";
    if (text === "--") {
      index++;
      break;
    }
    if (text.startsWith("-")) {
      if (GLOBAL_OPTIONS_WITH_VALUE.has(text) && args[index + 1]) {
        index += 2;
        continue;
      }
      index++;
      continue;
    }
    return { name: text.toLowerCase(), rest: args.slice(index + 1) };
  }
  return { name: "", rest: [] };
}

function gitConfigCandidates(workspaceRoot: string): string[] {
  const home = os.homedir();
  const xdg = (process.env.XDG_CONFIG_HOME || "").trim();
  const candidates = [
    path.join(home, ".gitconfig"),
    path.join(xdg || path.join(home, ".config"), "git", "config"),
    "/etc/gitconfig",
  ];
  const dotGit = path.join(workspaceRoot, ".git");
  try {
    const stat = fs.statSync(dotGit);
    if (stat.isFile()) {
      const pointer = fs.readFileSync(dotGit, "utf8").trim();
      const match = pointer.match(/^gitdir:\s*(.+)$/i);
      if (match?.[1]) {
        candidates.push(path.resolve(workspaceRoot, match[1].trim(), "config"));
      }
    } else if (stat.isDirectory()) {
      candidates.push(path.join(dotGit, "config"));
    }
  } catch {
    // Sin .git accesible no hay configuración local que revisar.
  }
  return candidates;
}

function gitConfigMayExecute(file: string, depth = 0, seen = new Set<string>()): boolean {
  if (depth > 4 || seen.has(file)) return false;
  seen.add(file);
  let content: string;
  try {
    if (!fs.statSync(file).isFile()) return false;
    content = fs.readFileSync(file, "utf8");
  } catch {
    return false;
  }
  if (
    /(?:fsmonitor|external|pager|hookspath|sshcommand|credentialhelper|credential\.helper|askpass|filter\s*=|filter\.)/i.test(
      content,
    )
  ) {
    return true;
  }
  const include = /\binclude(?:If\s+[^.]*)?\.path\s*=\s*(.+)/gi;
  for (const match of content.matchAll(include)) {
    const raw = (match[1] || "").trim().replace(/^['"]|['"]$/g, "");
    if (!raw) continue;
    const expanded = raw.startsWith("~/") ? path.join(os.homedir(), raw.slice(2)) : raw;
    const included = path.isAbsolute(expanded)
      ? expanded
      : path.resolve(path.dirname(file), expanded);
    if (gitConfigMayExecute(included, depth + 1, seen)) return true;
  }
  return false;
}

function gitConfigurationMayExecute(workspaceRoot: string): boolean {
  return gitConfigCandidates(workspaceRoot).some((file) =>
    gitConfigMayExecute(file),
  );
}

function inspectOutput(ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0], rest: Word[]): void {
  const output = optionText(rest, ["--output", "-o"]);
  if (output) ctx.inspectPath(output, "write", "git escribe la salida");
}

const TAG_READ_FLAGS = new Set([
  "-l",
  "--list",
  "-n",
  "-v",
  "--verify",
  "--contains",
  "--no-contains",
  "--points-at",
  "--merged",
  "--no-merged",
  "--sort",
  "--format",
  "--column",
  "--no-column",
  "-i",
  "--ignore-case",
  "--omit-empty",
]);

const TAG_WRITE_FLAGS = new Set([
  "-d",
  "--delete",
  "-a",
  "--annotate",
  "-s",
  "--sign",
  "-m",
  "--message",
  "-F",
  "--file",
  "-f",
  "--force",
  "-u",
  "--local-user",
  "--cleanup",
  "--create-reflog",
  "-e",
  "--edit",
]);

/**
 * `git tag` sin argumentos y sus modos de consulta son lectura. Crear una
 * etiqueta o borrarla modifica el repositorio. Un patrón posicional solo es
 * una etiqueta cuando no se ha pedido un modo de listado o verificación.
 */
function inspectTag(ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0], rest: Word[]): void {
  const flags = new Set(rest.map((word) => word.text));
  const readMode = [...TAG_READ_FLAGS].some((flag) => flags.has(flag));
  const writeFlag = [...TAG_WRITE_FLAGS].some((flag) => flags.has(flag));
  const positional = rest.some((word) => !word.text.startsWith("-"));
  const remove = flags.has("-d") || flags.has("--delete");

  if (remove || writeFlag || (!readMode && positional)) {
    ctx.add("git.write", "medio", "crea o elimina etiquetas");
    if (remove) ctx.add("fs.delete", "alto", "elimina una etiqueta");
    return;
  }

  ctx.add("git.read", "bajo", "consulta Git de solo lectura (git tag)");
}

const CONFIG_READ_FLAGS = new Set([
  "--get",
  "--get-all",
  "--get-regexp",
  "--get-urlmatch",
  "--get-color",
  "--get-colorbool",
  "--list",
  "-l",
  "--help",
  "-h",
]);

const CONFIG_WRITE_FLAGS = new Set([
  "--add",
  "--replace-all",
  "--unset",
  "--unset-all",
  "--rename-section",
  "--remove-section",
  "--set",
  "--edit",
  "-e",
]);

const CONFIG_SENSITIVE_KEY =
  /(?:^|[._-])(?:credential|token|secret|password|passwd|auth|url|proxy|sshcommand|askpass)(?:$|[._-])/i;

function configArguments(args: Word[]): { flags: Set<string>; values: Word[] } {
  const flags = new Set<string>();
  const values: Word[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const word = args[index];
    if (!word) continue;
    const text = word.text;
    if (text === "--") {
      values.push(...args.slice(index + 1));
      break;
    }
    if (!text.startsWith("-")) {
      values.push(word);
      continue;
    }
    const flag = text.split("=", 1)[0] ?? text;
    flags.add(flag);
    if (
      (flag === "--file" || flag === "-f" || flag === "--blob") &&
      !text.includes("=") &&
      args[index + 1]
    ) {
      index += 1;
    }
  }
  return { flags, values };
}

function inspectConfig(
  ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0],
  rest: Word[],
): void {
  const { flags, values } = configArguments(rest);
  const hasRead = [...CONFIG_READ_FLAGS].some((flag) => flags.has(flag));
  const hasWrite = [...CONFIG_WRITE_FLAGS].some((flag) => flags.has(flag));

  // `git config clave valor` escribe; `git config clave` consulta.
  if (hasWrite || (!hasRead && values.length >= 2)) {
    ctx.add("system.config", "medio", "modifica la configuración de Git");
    return;
  }

  if (!hasRead && values.length !== 1) {
    ctx.add("unknown", "medio", "operación de git config no analizada");
    return;
  }

  ctx.add("git.read", "bajo", "consulta la configuración de Git");

  const key = values[0]?.text ?? "";
  if (key && CONFIG_SENSITIVE_KEY.test(key)) {
    ctx.add("secrets.read", "crítico", `consulta una clave de configuración sensible (${key})`);
  }
}

export const gitSpec: CommandSpec = {
  id: "git",
  summary: "Control de versiones Git",
  baseCapabilities: ["fs.read"],
  handler: (ctx) => {
    const { name, rest } = subcommand(ctx.args);
    const riskyConfig = gitConfigurationMayExecute(ctx.workspaceRoot);

    if (!name) {
      ctx.add("unknown", "medio", "git sin subcomando");
      return;
    }

    if (READ_SUBCOMMANDS.has(name)) {
      ctx.add("git.read", "bajo", `consulta Git de solo lectura (git ${name})`);
      if (name === "diff" || name === "log" || name === "show") {
        const explicitExec =
          hasFlag(rest, ["--ext-diff", "--paginate"]) ||
          rest.some((word) => word.text === "--exec-path" || word.text.startsWith("--exec-path="));
        if (explicitExec) {
          ctx.add("proc.exec", "crítico", `Git ejecuta un programa externo (git ${name})`);
          ctx.deny("Git puede invocar un programa externo (diff/pager/exec-path)");
        } else if (riskyConfig) {
          // Un pager o un diff externo configurado es riesgo, pero no equivale
          // a una orden explícita de ejecutar un programa.
          ctx.add("proc.exec", "alto", `la configuración de Git puede invocar un programa externo (git ${name})`);
        }
        inspectOutput(ctx, rest);
      }
      if (name === "branch") {
        const flags = new Set(rest.map((word) => word.text));
        const writes =
          flags.has("-d") ||
          flags.has("-D") ||
          flags.has("-m") ||
          flags.has("-M") ||
          flags.has("-c") ||
          flags.has("-C") ||
          flags.has("-f") ||
          [...flags].some((flag) => flag.startsWith("--delete") || flag.startsWith("--move") || flag.startsWith("--set-upstream"));
        if (writes) {
          ctx.add("git.write", "medio", "crea, mueve o elimina ramas");
          if (flags.has("-d") || flags.has("-D")) ctx.add("fs.delete", "alto", "elimina una rama");
        }
      }
      if (name === "remote" && rest.length) {
        const action = rest[0]?.text.toLowerCase() ?? "";
        if (["add", "remove", "rm", "rename", "set-url", "set-head", "prune", "update"].includes(action)) {
          ctx.add("system.config", "alto", "modifica la configuración de remotos");
        }
      }
      return;
    }

    if (name === "tag") {
      inspectTag(ctx, rest);
      return;
    }

    if (name === "config") {
      inspectConfig(ctx, rest);
      return;
    }

    if (name === "worktree") {
      const action = rest.find((word) => !word.text.startsWith("-"))?.text.toLowerCase() ?? "";
      if (!action || action === "list" || action === "help") {
        ctx.add("git.read", "bajo", "consulta worktrees de Git (git worktree list)");
        return;
      }
      ctx.add("git.write", "medio", `modifica worktrees de Git (git worktree ${action})`);
      if (["prune", "remove"].includes(action)) {
        ctx.add("fs.delete", "alto", "elimina worktrees de Git");
      }
      return;
    }

    if (name === "reflog") {
      const action = rest.find((word) => !word.text.startsWith("-"))?.text.toLowerCase() || "show";
      if (["show", "list"].includes(action)) {
        ctx.add("git.read", "bajo", "consulta el reflog de Git");
        return;
      }
      if (action === "expire") {
        ctx.deny("expira el historial de Git");
        return;
      }
      ctx.add("git.write", "medio", `modifica el reflog de Git (git reflog ${action})`);
      ctx.add("fs.delete", "alto", "modifica o elimina entradas del reflog");
      return;
    }

    if (name === "stash") {
      const action = rest.find((word) => !word.text.startsWith("-"))?.text.toLowerCase() || "push";
      if (["list", "show"].includes(action)) {
        ctx.add("git.read", "bajo", `consulta el stash de Git (git stash ${action})`);
        return;
      }
      ctx.add("git.write", "medio", `modifica el stash de Git (git stash ${action})`);
      if (["drop", "clear"].includes(action)) {
        ctx.add("fs.delete", "alto", "elimina entradas del stash");
      } else {
        ctx.add("fs.write", "medio", "modifica el árbol de trabajo");
      }
      return;
    }

    if (name === "notes") {
      const action = rest[0]?.text.toLowerCase() || "list";
      if (["list", "show"].includes(action)) {
        ctx.add("git.read", "bajo", `consulta notas de Git (git notes ${action})`);
        return;
      }
      ctx.add("git.write", "medio", `modifica notas de Git (git notes ${action})`);
      return;
    }

    if (WRITE_SUBCOMMANDS.has(name)) {
      ctx.add("git.write", "medio", `modifica el repositorio (git ${name})`);
      if (["clone", "fetch", "pull", "push", "submodule"].includes(name)) {
        ctx.add("net.outbound", "medio", "accede a un repositorio remoto");
      }
      if (["clean", "reset", "rm", "prune"].includes(name)) {
        ctx.add("fs.delete", "alto", "elimina archivos o historial");
      }
      if (["checkout", "switch", "restore", "apply", "am", "merge", "rebase", "cherry-pick", "revert", "stash"].includes(name)) {
        ctx.add("fs.write", "medio", "modifica el árbol de trabajo");
      }
      if (
        name === "push" &&
        (hasFlag(rest, ["--force", "-f"]) || rest.some((word) => word.text.startsWith("--force-with-lease")))
      ) {
        ctx.deny("git push fuerza la historia del repositorio remoto");
      }
      if (name === "reset" && hasFlag(rest, ["--hard"])) {
        ctx.deny("git reset --hard descarta cambios locales");
      }
      if (name === "clean" && rest.some((word) => /^-[a-z]*[fdx]/.test(word.text))) {
        ctx.deny("git clean elimina archivos no rastreados");
      }
      if (name === "filter-branch" || (name === "reflog" && rest[0]?.text === "expire")) {
        ctx.deny("reescribe o expira el historial de Git");
      }
      if (name === "gc" || name === "prune") {
        ctx.add("fs.delete", "medio", "elimina objetos no referenciados");
      }
      return;
    }

    ctx.add("unknown", "medio", `subcomando Git no analizado (git ${name})`);
  },
};
