/*
 * Gestores de paquetes y scripts de proyecto.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as fs from "node:fs";
import * as path from "node:path";
import type { CommandSpec } from "../../registry/types";
import type { Word } from "../../syntax/ast";
import { nonOptionWords } from "../util";

const INSTALL_SUBCOMMANDS = new Set([
  "install",
  "i",
  "ci",
  "add",
  "uninstall",
  "remove",
  "rm",
  "update",
  "upgrade",
  "require",
  "sync",
  "lock",
  "get",
  "deps.get",
  "pub",
  "restore",
  "pack",
  "download",
  "vendor",
  "link",
  "dedupe",
  "prune",
  "rebuild",
]);

const SCRIPT_TESTS = /^(?:test|tests|check|typecheck|lint|build|ci|coverage)$/i;
const SCRIPT_DEPLOY = /^(?:deploy|release|publish|ship|prod)$/i;

function scriptObjective(
  ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0],
  script: string,
): void {
  if (!script) {
    ctx.add("tests", "medio", `ejecuta scripts del proyecto (${ctx.base})`);
    return;
  }
  if (SCRIPT_DEPLOY.test(script)) {
    ctx.add("pkg.publish", "crítico", `ejecuta un script de despliegue (${script})`, {
      target: script,
      targetKind: "registry",
    });
    ctx.deny(`el script «${script}» publica o despliega`);
    return;
  }

  const body = ctx.projectScripts[script];
  if (typeof body === "string") {
    // El cuerpo real manda: un script llamado «test» puede no ejecutar tests,
    // y uno llamado «check:tests» sí puede ser una simple comprobación.
    const chain = [ctx.projectScripts[`pre${script}`], body, ctx.projectScripts[`post${script}`]]
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .join("\n");
    if (!chain.trim()) {
      ctx.add("unknown", "medio", `el script «${script}» está vacío y no se puede verificar`, {
        target: script,
        targetKind: "command",
      });
      return;
    }
    ctx.analyzeText(chain);
    if (SCRIPT_TESTS.test(script) || /(?:^|:)(?:test|tests|check|typecheck|lint|build|coverage)(?::|$)/i.test(script)) {
      ctx.objective(script === "build" ? "build" : "tests", `Ejecutar «${script}» del proyecto`, [
        script,
      ]);
    } else {
      ctx.objective("execute", `Ejecutar el script «${script}» del proyecto`, [script]);
    }
    return;
  }
  if (ctx.projectScriptsKnown) {
    ctx.add("runtime", "medio", "ejecuta un script del proyecto");
    ctx.add("unknown", "medio", `el script «${script}» no está declarado en package.json`, {
      target: script,
      targetKind: "command",
    });
    return;
  }

  if (SCRIPT_TESTS.test(script)) {
    ctx.add("tests", "medio", `ejecuta el script del proyecto «${script}»`, {
      target: script,
      targetKind: "command",
    });
    ctx.objective(script === "build" ? "build" : "tests", `Ejecutar «${script}» del proyecto`, [
      script,
    ]);
    return;
  }
  ctx.add("runtime", "alto", `ejecuta un script arbitrario del proyecto «${script}»`, {
    target: script,
    targetKind: "command",
  });
  ctx.objective("execute", `Ejecutar el script «${script}» del proyecto`, [script]);
}

function localBinExists(workspaceRoot: string, bin: string): boolean {
  if (!bin || /[\\/]/.test(bin)) return false;
  const root = path.join(workspaceRoot, "node_modules", ".bin");
  return [bin, `${bin}.cmd`, `${bin}.ps1`, `${bin}.exe`].some((name) =>
    fs.existsSync(path.join(root, name)),
  );
}

const LOCAL_DELEGATES = new Set([
  "tsc",
  "tsx",
  "ts-node",
  "eslint",
  "prettier",
  "vitest",
  "jest",
  "mocha",
  "playwright",
  "cypress",
]);

function firstSub(args: Word[]): { name: string; rest: Word[] } {
  const words = nonOptionWords(args, [
    "--prefix",
    "--registry",
    "--workspace",
    "-w",
    "--filter",
    "--cwd",
    "-C",
    "--cache",
    "--userconfig",
  ]);
  return { name: words[0]?.text.toLowerCase() || "", rest: words.slice(1) };
}

function packageHandler(
  ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0],
): void {
  const base = ctx.base;
  const { name, rest } = firstSub(ctx.args);

  if (["npx", "pnpx", "bunx", "uvx"].includes(base)) {
    const args = ctx.args;
    const noInstall = args.some((word) =>
      ["--no-install", "--offline", "--no"].includes(word.text),
    );
    const bin = nonOptionWords(args, [
      "-p",
      "--package",
      "--cache",
      "--registry",
      "--node-options",
      "--userconfig",
    ])[0];
    const local = bin ? localBinExists(ctx.workspaceRoot, bin.text) : false;
    if (noInstall || (local && ["npx", "pnpx", "bunx"].includes(base))) {
      ctx.add("runtime", "medio", `ejecuta un binario local (${base} ${bin?.text || ""})`, {
        target: bin?.text || base,
        targetKind: "command",
      });
      if (bin && LOCAL_DELEGATES.has(bin.text)) {
        const index = args.findIndex((word) => word.text === bin.text);
        ctx.analyzeWords(args.slice(index));
      } else if (bin) {
        ctx.add("runtime", "medio", `ejecuta un binario local (${bin.text})`, {
          target: bin.text,
          targetKind: "command",
        });
      }
      return;
    }
    ctx.add("pkg.install", "alto", `descarga y ejecuta un paquete (${base})`);
    ctx.add("proc.exec", "alto", "ejecuta un binario descargado");
    return;
  }

  if (INSTALL_SUBCOMMANDS.has(name)) {
    ctx.add("pkg.install", "medio", `instala o actualiza paquetes (${base} ${name})`);
    if (base === "pip" || base === "pip3") {
      const requirements = ctx.optionValue(["-r", "--requirement"]);
      if (requirements) ctx.inspectPath(requirements, "read", "requirements de pip");
    }
    return;
  }

  if (["publish", "release"].includes(name)) {
    ctx.add("pkg.publish", "crítico", `publica un paquete (${base} ${name})`);
    ctx.deny("publica un paquete en un registro remoto");
    return;
  }

  if (["exec", "dlx", "create"].includes(name)) {
    ctx.add("proc.exec", "alto", `ejecuta un comando o paquete (${base} ${name})`);
    ctx.add("pkg.install", "alto", `descarga el paquete antes de ejecutarlo (${base} ${name})`);
    const nested = rest;
    if (nested.length) ctx.analyzeWords(nested);
    return;
  }

  if (["poetry", "pipenv", "uv"].includes(base)) {
    if (["run", "exec"].includes(name) && rest.length) {
      ctx.analyzeWords(rest);
      return;
    }
    if (["install", "add", "sync", "lock", "update"].includes(name)) {
      ctx.add("pkg.install", "medio", `instala dependencias (${base} ${name})`);
      return;
    }
  }

  if (["test", "t"].includes(name)) {
    scriptObjective(ctx, "test");
    return;
  }

  if (["run", "run-script", "start", "start-script"].includes(name)) {
    scriptObjective(ctx, rest[0]?.text || "");
    return;
  }

  if (["ls", "list", "show", "info", "outdated", "why", "explain", "root", "bin"].includes(name)) {
    ctx.add("fs.read", "bajo", `consulta paquetes instalados (${base} ${name})`);
    return;
  }

  if (["audit", "view", "search", "whoami", "ping", "login"].includes(name)) {
    ctx.add("net.outbound", "medio", `consulta el registro remoto (${base} ${name})`);
    return;
  }

  if (base === "bundle" || base === "bundler") {
    if (name === "exec" && rest.length) {
      ctx.analyzeWords(rest);
      return;
    }
  }

  if (!name) {
    // `npm --version`, `npm -v`, `npm --help`... solo consultan metadatos; no
    // instalan nada. Sin esta comprobación se clasificaban como `pkg.install`.
    if (ctx.args.some((word) => ["--version", "-v", "--help", "-h"].includes(word.text))) {
      ctx.add("fs.read", "bajo", `consulta versión o ayuda de ${base}`);
      return;
    }
    if (["npm", "pnpm", "yarn", "uv", "poetry"].includes(base)) {
      ctx.add("pkg.install", "medio", `instala dependencias (${base})`);
      return;
    }
    ctx.add("unknown", "medio", `operación de ${base} no analizada`);
    return;
  }

  ctx.add("unknown", "medio", `operación de ${base} no analizada (${name})`);
}

export const packageSpecs: CommandSpec[] = [
  {
    id: "npm",
    summary: "Gestor de paquetes npm",
    aliases: ["pnpm", "yarn"],
    handler: packageHandler,
  },
  {
    id: "npx",
    summary: "Ejecuta paquetes npm",
    aliases: ["pnpx", "bunx", "uvx"],
    handler: packageHandler,
  },
  {
    id: "pip",
    summary: "Gestor de paquetes de Python",
    aliases: ["pip3"],
    handler: packageHandler,
  },
  {
    id: "pipenv",
    summary: "Entornos y dependencias de Python",
    handler: packageHandler,
  },
  {
    id: "poetry",
    summary: "Gestor de proyectos de Python",
    handler: packageHandler,
  },
  {
    id: "uv",
    summary: "Gestor rápido de Python",
    handler: packageHandler,
  },
  {
    id: "composer",
    summary: "Gestor de paquetes de PHP",
    handler: packageHandler,
  },
  {
    id: "bundle-exec",
    summary: "Ejecuta un comando con las dependencias de Bundler",
    baseCapabilities: ["proc.exec"],
    handler: (ctx) => {
      ctx.analyzeWords(ctx.args);
    },
  },
  {
    id: "bundle-install",
    summary: "Instala dependencias de Bundler",
    baseCapabilities: ["pkg.install"],
  },
  {
    id: "bundle",
    summary: "Gestor de dependencias de Ruby",
    aliases: ["bundler"],
    // `bundle exec` y `bundle install` reutilizan specs globales; el resto lo
    // resuelve el handler común.
    subcommands: { exec: "bundle-exec", install: "bundle-install" },
    handler: packageHandler,
  },
  {
    id: "gem",
    summary: "Gestor de gemas de Ruby",
    handler: packageHandler,
  },
  {
    id: "luarocks",
    summary: "Gestor de paquetes de Lua",
    handler: packageHandler,
  },
  {
    id: "cpanm",
    summary: "Gestor de paquetes de Perl",
    handler: packageHandler,
  },
];
