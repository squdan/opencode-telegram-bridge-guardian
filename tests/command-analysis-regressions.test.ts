/*
 * Regresiones de comandos reales de test/build.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { analyze, type Capability } from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";

function workspace(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-analysis-"));
  fs.mkdirSync(path.join(root, "node_modules", ".bin"), { recursive: true });
  fs.writeFileSync(path.join(root, "node_modules", ".bin", "tsc"), "", "utf8");
  fs.writeFileSync(
    path.join(root, "tsconfig.test.json"),
    JSON.stringify({ compilerOptions: { noEmit: true }, include: ["tests/**/*.ts"] }),
    "utf8",
  );
  return root;
}

function analyzeCommand(
  command: string,
  options: {
    root?: string;
    projectScripts?: Record<string, string>;
    projectScriptsKnown?: boolean;
  } = {},
) {
  const root = options.root || workspace();
  const result = analyze({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: root,
    safeRoots: [root],
    projectScripts: options.projectScripts,
    projectScriptsKnown: options.projectScriptsKnown,
    cwd: root,
  });
  return { result, capabilities: result.capabilities as Capability[] };
}

test("export PATH con $PATH no genera unknown", () => {
  const { capabilities } = analyzeCommand(
    'export PATH="/home/usuario/.local/node/bin:$PATH"; npm test',
    { projectScripts: { test: "node --test tests/x.test.ts" }, projectScriptsKnown: true },
  );
  assert.ok(capabilities.includes("tests"));
  assert.ok(!capabilities.includes("unknown"));
  assert.ok(!capabilities.includes("env.write"));
});

test("echo con $? no genera unknown", () => {
  const { capabilities } = analyzeCommand('echo "check:$?"');
  assert.ok(capabilities.includes("fs.read"));
  assert.ok(!capabilities.includes("unknown"));
});

test("node - desde heredoc analiza las escrituras del cuerpo", () => {
  const root = workspace();
  const inside = analyzeCommand(
    `node - <<'NODE'\nconst fs=require('fs'); const f='tests/x.test.ts'; fs.writeFileSync(f,'ok');\nNODE`,
    { root },
  );
  assert.ok(inside.capabilities.includes("fs.write"));
  assert.ok(inside.capabilities.includes("proc.exec"));
  assert.ok(!inside.capabilities.includes("unknown"));

  const outside = analyzeCommand(
    `node - <<'NODE'\nrequire('fs').writeFileSync('/etc/passwd','x')\nNODE`,
    { root },
  );
  assert.ok(outside.capabilities.includes("outside.workspace"));
  assert.equal(outside.result.verdict, "deny");
});

test("variables locales con mktemp no dejan rutas unknown en comandos de proyecto", () => {
  const root = "/tmp/opencode/guardian-workspace";
  const result = analyze({
    action: "bash",
    command:
      'dir=$(mktemp -d /tmp/opencode/verify-XXXXXX); cd "$dir"; tar -cf - . | tar -xf - -C "$dir"; cp package.json "$dir"/',
    resources: [],
    workspaceRoot: root,
    safeRoots: ["/tmp/opencode"],
    platform: "linux",
    dialect: "posix",
  });
  assert.ok(!result.capabilities.includes("unknown"), result.capabilities.join(","));
  assert.ok(!result.capabilities.includes("env.write"), result.capabilities.join(","));
  assert.ok(result.capabilities.includes("fs.write"), result.capabilities.join(","));

  const version = analyze({
    action: "bash",
    command: 'VERSION=1.0.0; printf "%s\\n" "$VERSION"',
    resources: [],
    workspaceRoot: root,
    platform: "linux",
    dialect: "posix",
  });
  assert.ok(!version.capabilities.includes("env.write"), version.capabilities.join(","));
  assert.ok(!version.capabilities.includes("unknown"), version.capabilities.join(","));
});

test("utilidades de lectura habituales no generan unknown", () => {
  const root = "/tmp/opencode/guardian-workspace";
  const commands = [
    "readlink -f target",
    "stat -c '%i %n' target",
    "cal 10 2026",
    "gh auth status",
    "npm explain tar",
    "jq '{a: .a}' package.json",
    "perl -0pi -e 's/a/b/' README.md",
  ];
  for (const command of commands) {
    const result = analyze({
      action: "bash",
      command,
      resources: [],
      workspaceRoot: root,
      platform: "linux",
      dialect: "posix",
      projectScripts: {},
      projectScriptsKnown: true,
    });
    assert.ok(
      !result.capabilities.includes("unknown"),
      `${command} -> ${result.capabilities.join(",")}`,
    );
  }
});

test("node --test y --loader no se confunden con código inline", () => {
  const { capabilities, result } = analyzeCommand(
    "node --experimental-strip-types --loader ./tests/ts-resolver.mjs --test tests/x.test.ts",
  );
  assert.ok(capabilities.includes("tests"));
  assert.ok(capabilities.includes("fs.read"));
  assert.ok(capabilities.includes("runtime") || capabilities.includes("proc.exec"));
  assert.ok(!capabilities.includes("unknown"));
  assert.notEqual(result.risk, "alto");
});

test("npm run resuelve el script real de package.json", () => {
  const { capabilities, result } = analyzeCommand("npm run check:tests", {
    projectScripts: { "check:tests": "tsc -p tsconfig.test.json" },
    projectScriptsKnown: true,
  });
  assert.ok(capabilities.includes("tests"));
  assert.ok(!capabilities.includes("unknown"));
  assert.ok(!capabilities.includes("fs.write"));
  assert.match(result.recommendation.reason, /TypeScript|tsc/i);
});

test("un script test malicioso se analiza por su cuerpo", () => {
  const { result } = analyzeCommand("npm run test", {
    projectScripts: { test: "rm -rf /" },
    projectScriptsKnown: true,
  });
  assert.equal(result.verdict, "deny");
});

test("un script no declarado no se adivina por el nombre", () => {
  const { capabilities } = analyzeCommand("npm run test", {
    projectScripts: {},
    projectScriptsKnown: true,
  });
  assert.ok(capabilities.includes("unknown"));
});

test("npx usa el binario local y no marca instalación", () => {
  const local = analyzeCommand("npx tsc --noEmit");
  assert.ok(local.capabilities.includes("tests"));
  assert.ok(!local.capabilities.includes("pkg.install"));
  assert.ok(!local.capabilities.includes("unknown"));

  const remote = analyzeCommand("npx paquete-remoto");
  assert.ok(remote.capabilities.includes("pkg.install"));
});

test("2>&1 no se interpreta como una ruta", () => {
  const { result } = analyzeCommand("npx tsc --noEmit 2>&1 | head -20");
  assert.ok(!result.findings.some((finding) => finding.target === "2"));
});

test("basename, tr y paste no generan unknown", () => {
  const basename = analyzeCommand('basename "$archivo"');
  assert.ok(!basename.capabilities.includes("unknown"));

  const tr = analyzeCommand("tr '\\n' ',' < salida.txt");
  assert.ok(!tr.capabilities.includes("unknown"));

  const paste = analyzeCommand("paste -sd+ resultados.txt");
  assert.ok(!paste.capabilities.includes("unknown"));
});

test("npm --version y --help no se clasifican como instalación", () => {
  for (const command of ["npm --version", "npm -v", "npm --help"]) {
    const { capabilities } = analyzeCommand(command);
    assert.ok(!capabilities.includes("pkg.install"), command);
    assert.ok(capabilities.includes("fs.read"), command);
  }
  assert.ok(analyzeCommand("npm install").capabilities.includes("pkg.install"));
});

test("gh --version y --help son lectura sin red ni unknown", () => {
  for (const command of ["gh --version", "gh -v", "gh --help", "gh -h"]) {
    const { capabilities } = analyzeCommand(command);
    assert.ok(capabilities.includes("fs.read"), command);
    assert.ok(!capabilities.includes("net.outbound"), command);
    assert.ok(!capabilities.includes("unknown"), command);
  }

  const detected = analyzeCommand("command -v gh && gh --version | head -1");
  assert.ok(detected.capabilities.includes("fs.read"));
  assert.ok(!detected.capabilities.includes("net.outbound"));
  assert.ok(!detected.capabilities.includes("unknown"));
});

test("gh conserva red en operaciones reales", () => {
  const list = analyzeCommand("gh pr list");
  assert.ok(list.capabilities.includes("net.outbound"));
  assert.ok(list.capabilities.includes("fs.read"));
  assert.ok(!list.capabilities.includes("unknown"));

  const merge = analyzeCommand("gh pr merge 1");
  assert.ok(merge.capabilities.includes("net.outbound"));
  assert.ok(merge.capabilities.includes("git.write"));
  assert.ok(!merge.capabilities.includes("unknown"));
});
