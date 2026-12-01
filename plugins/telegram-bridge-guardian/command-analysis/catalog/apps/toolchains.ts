/*
 * Test runners, toolchains y herramientas de build.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as fs from "node:fs";
import * as path from "node:path";
import type { CommandSpec } from "../../registry/types";
import type { Word } from "../../syntax/ast";
import { nonOptionWords } from "../util";

const MAX_CONFIG_READ_BYTES = 256 * 1024;

/**
 * Lee un fichero de configuración solo si es regular y está acotado. Evita que
 * `tsc -p /dev/zero`, un FIFO o un fichero enorme bloqueen el análisis.
 */
function readRegularTextFile(file: string): string | null {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > MAX_CONFIG_READ_BYTES) return null;
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

const TEST_RUNNERS = new Set([
  "pytest",
  "py.test",
  "jest",
  "vitest",
  "mocha",
  "rspec",
  "phpunit",
  "ctest",
  "tox",
  "nox",
  "rake",
  "playwright",
  "cypress",
]);

const TEST_SUBCOMMANDS: Record<string, Set<string>> = {
  go: new Set(["test", "build", "run", "vet"]),
  cargo: new Set(["test", "build", "check", "run", "bench", "clippy"]),
  dotnet: new Set(["test", "build", "run"]),
  swift: new Set(["test", "build", "run"]),
  cabal: new Set(["build", "test", "run", "check"]),
  stack: new Set(["build", "test", "run", "bench"]),
  mix: new Set(["test", "compile", "run"]),
  dart: new Set(["test", "build", "run", "compile"]),
  flutter: new Set(["test", "build", "run"]),
  xcodebuild: new Set(["test", "build", "archive"]),
};

const INSTALL_SUBCOMMANDS = new Set([
  "install",
  "add",
  "update",
  "upgrade",
  "get",
  "pack",
  "restore",
  "mod",
  "pub",
  "deps.get",
  "sync",
  "lock",
  "download",
  "vendor",
  "require",
]);

const BUILD_TOOLS = new Set([
  "make",
  "gcc",
  "g++",
  "clang",
  "clang++",
  "cc",
  "c++",
  "kotlinc",
  "scalac",
  "rustc",
  "swiftc",
  "ghc",
  "nim",
  "zig",
  "cmake",
  "ninja",
  "meson",
  "bazel",
  "buck2",
  "rebar3",
  "msbuild",
]);

function firstWords(args: Word[]): string[] {
  return nonOptionWords(args).map((word) => word.text.toLowerCase());
}

function toolchainHandler(ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0]): void {
  const base = ctx.base;
  const words = firstWords(ctx.args);
  const sub = words[0] || "";

  if (TEST_RUNNERS.has(base)) {
    ctx.add("tests", "medio", `ejecuta tests del proyecto (${base})`, {
      target: base,
      targetKind: "command",
    });
    ctx.objective("tests", `Ejecutar tests con ${base}`);
    return;
  }

  const known = TEST_SUBCOMMANDS[base];
  if (known) {
    if (known.has(sub)) {
      ctx.add("tests", "medio", `ejecuta tests/build del proyecto (${base} ${sub})`, {
        target: `${base} ${sub}`,
        targetKind: "command",
      });
      ctx.objective(sub === "build" || sub === "compile" ? "build" : "tests", `Ejecutar ${base} ${sub}`);
      if (["clippy", "vet"].includes(sub) && ctx.args.some((word) => word.text === "--fix")) {
        ctx.add("fs.write", "medio", "la herramienta aplica correcciones automáticas");
      }
      return;
    }
    if (INSTALL_SUBCOMMANDS.has(sub)) {
      ctx.add("pkg.install", "medio", `instala o publica dependencias (${base} ${sub})`);
      return;
    }
    if (sub === "publish") {
      ctx.add("pkg.publish", "crítico", `publica un paquete (${base} publish)`);
      ctx.deny("publica un paquete en un registro remoto");
      return;
    }
    ctx.add("unknown", "medio", `subcomando de ${base} no analizado (${sub})`);
    return;
  }

  if (BUILD_TOOLS.has(base)) {
    const joined = ctx.args.map((word) => word.text).join(" ");
    if (/(?:^|\s)(?:install|deploy|publish)(?:\s|$)/i.test(joined)) {
      ctx.add("pkg.install", "medio", `instala o publica artefactos (${base})`);
      return;
    }
    ctx.add("tests", "medio", `ejecuta el build del proyecto (${base})`, {
      target: base,
      targetKind: "command",
    });
    ctx.objective("build", `Compilar o construir con ${base}`);
  }
}

const specFor = (id: string, aliases?: string[]): CommandSpec => ({
  id,
  summary: `Toolchain ${id}`,
  aliases,
  handler: toolchainHandler,
});

const tscSpec: CommandSpec = {
  id: "tsc",
  summary: "Compilador de TypeScript",
  handler: (ctx) => {
    if (ctx.args.some((word) => ["--version", "-v", "-V"].includes(word.text))) {
      ctx.add("fs.read", "bajo", "consulta la versión de TypeScript");
      return;
    }
    const noEmitFlag = ctx.args.some(
      (word) => word.text === "--noEmit" || word.text === "--emitDeclarationOnly",
    );
    const projectIndex = ctx.args.findIndex((word) => word.text === "-p" || word.text === "--project");
    const projectValue =
      projectIndex >= 0 ? ctx.args[projectIndex + 1]?.text : undefined;
    let projectNoEmit = false;
    const projectFile = projectValue
      ? path.resolve(ctx.cwd, projectValue)
      : path.resolve(ctx.cwd, "tsconfig.json");
    try {
      const stat = fs.statSync(projectFile);
      const candidate = stat.isDirectory()
        ? path.join(projectFile, "tsconfig.json")
        : projectFile;
      const content = readRegularTextFile(candidate);
      projectNoEmit = content
        ? /"noEmit"\s*:\s*true/.test(content)
        : false;
    } catch {
      projectNoEmit = false;
    }
    const noEmit = noEmitFlag || projectNoEmit;
    ctx.add("tests", "medio", "compila o verifica TypeScript", {
      target: "tsc",
      targetKind: "command",
    });
    ctx.objective("build", "Compilar o verificar TypeScript con tsc");
    if (!noEmit) {
      ctx.add("fs.write", "medio", "tsc escribe los archivos compilados");
    }
    for (const option of ["-p", "--project", "--outDir", "--outFile", "--declarationDir", "--tsBuildInfoFile"]) {
      const index = ctx.args.findIndex((word) => word.text === option);
      const value = index >= 0 ? ctx.args[index + 1]?.text : undefined;
      if (!value) continue;
      const effect = ["-p", "--project"].includes(option) ? "read" : "write";
      ctx.inspectPath(value, effect, `ruta indicada por tsc ${option}`);
    }
    for (const word of nonOptionWords(ctx.args, [
      "-p",
      "--project",
      "--outDir",
      "--outFile",
      "--declarationDir",
      "--tsBuildInfoFile",
    ])) {
      ctx.inspectPath(word.text, "read", "archivo o configuración de tsc");
    }
  },
};

export const toolchainSpecs: CommandSpec[] = [
  tscSpec,
  specFor("pytest"),
  specFor("py.test"),
  specFor("jest"),
  specFor("vitest"),
  specFor("mocha"),
  specFor("rspec"),
  specFor("phpunit"),
  specFor("ctest"),
  specFor("tox"),
  specFor("nox"),
  specFor("rake"),
  specFor("playwright"),
  specFor("cypress"),
  ...Object.keys(TEST_SUBCOMMANDS).map((id) => specFor(id)),
  ...[...BUILD_TOOLS].map((id) => specFor(id)),
];
