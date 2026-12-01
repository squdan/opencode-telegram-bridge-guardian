/*
 * Análisis de código inline: literales frente a código ejecutado.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";

function run(command: string) {
  return analyze({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: "/tmp/workspace",
    platform: "linux",
  });
}

test("una cadena con rm -rf / no se trata como operación destructiva", () => {
  const result = run(`node -e "const cases = [\\"rm -rf /\\"]; console.log(cases)"`);
  assert.ok(result.capabilities.includes("proc.inline"));
  assert.ok(!result.capabilities.includes("fs.delete"), result.capabilities.join(","));
  assert.notEqual(result.verdict, "deny");
});

test("execSync con un comando destructivo se deniega", () => {
  const result = run(`node -e "require(\\"child_process\\").execSync(\\"rm -rf /\\")"`);
  assert.ok(result.capabilities.includes("fs.delete"), result.capabilities.join(","));
  assert.equal(result.verdict, "deny");
});

test("os.system con un comando destructivo se deniega", () => {
  const result = run(`python3 -c "import os; os.system(\\"rm -rf /\\")"`);
  assert.ok(result.capabilities.includes("fs.delete"), result.capabilities.join(","));
  assert.equal(result.verdict, "deny");
});

test("execSync benigno no se confunde con un borrado", () => {
  const result = run(`node -e "require(\\"child_process\\").execSync(\\"ls\\")"`);
  assert.ok(result.capabilities.includes("proc.exec"));
  assert.ok(!result.capabilities.includes("fs.delete"), result.capabilities.join(","));
});

test("un comando inline dinámico conserva unknown", () => {
  const result = run(`node -e "require(\\"child_process\\").execSync(process.argv[2])"`);
  assert.ok(result.capabilities.includes("unknown"), result.capabilities.join(","));
});
