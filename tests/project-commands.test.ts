/*
 * Comandos de proyecto: PATH, scripts de package.json y node --test.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";

const WORKSPACE = "/tmp/guardian-project";
const SCRIPTS = {
  check: "tsc --noEmit",
  "check:tests": "tsc -p tsconfig.test.json",
  build: "tsc -p .",
  test: "node --experimental-strip-types --loader ./tests/ts-resolver.mjs --test tests/**/*.test.ts",
};

function run(command: string) {
  return analyze({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: WORKSPACE,
    platform: "linux",
    projectScripts: SCRIPTS,
    projectScriptsKnown: true,
  });
}

test("PATH + npm run check no deja unknown", () => {
  const result = run("PATH=/home/usuario/node/bin:$PATH npm run check");
  assert.ok(result.capabilities.includes("tests"));
  assert.ok(result.capabilities.includes("env.path"));
  assert.ok(!result.capabilities.includes("unknown"), result.capabilities.join(","));
  assert.equal(result.selection.coverage, 1);
});

test("PATH + npm test resuelve el script real y no deja unknown", () => {
  const result = run("PATH=/home/usuario/node/bin:$PATH npm test");
  assert.ok(result.capabilities.includes("tests"), result.capabilities.join(","));
  assert.ok(!result.capabilities.includes("unknown"), result.capabilities.join(","));
});

test("PATH entrecomillado y encadenado no deja unknown", () => {
  const result = run(
    'PATH="/home/usuario/node/bin:$PATH" npm run check && PATH="/home/usuario/node/bin:$PATH" npm run check:tests',
  );
  assert.ok(result.capabilities.includes("tests"), result.capabilities.join(","));
  assert.ok(result.capabilities.includes("env.path"), result.capabilities.join(","));
  assert.ok(!result.capabilities.includes("unknown"), result.capabilities.join(","));
});

test("node --test con patrón glob se clasifica como tests y lectura", () => {
  const result = run(
    "PATH=/home/usuario/node/bin:$PATH node --experimental-strip-types --loader ./tests/ts-resolver.mjs --test tests/**/*.test.ts",
  );
  assert.ok(result.capabilities.includes("tests"), result.capabilities.join(","));
  assert.ok(result.capabilities.includes("fs.read"));
  assert.ok(!result.capabilities.includes("unknown"), result.capabilities.join(","));
});

test("un script de proyecto ausente sigue siendo unknown", () => {
  const result = run("npm run inexistente");
  assert.ok(result.capabilities.includes("unknown"), result.capabilities.join(","));
});
