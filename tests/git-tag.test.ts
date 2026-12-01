/*
 * Etiquetas de Git: consultar no debe confundirse con crear o borrar.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";

const WORKSPACE = "/tmp/opencode/guardian-workspace";

function caps(command: string) {
  return analyze({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: WORKSPACE,
  }).capabilities;
}

test("git tag de solo lectura no se clasifica como escritura", () => {
  const commands = [
    "git tag",
    "git tag -l",
    "git tag --list",
    "git tag -l 'v*'",
    "git tag -n",
    "git tag -v v1.0.0",
    "git tag --contains HEAD",
    "git tag --points-at HEAD",
    "git tag --sort=-creatordate",
  ];

  for (const command of commands) {
    const result = caps(command);
    assert.ok(result.includes("git.read"), `${command} -> ${result.join(",")}`);
    assert.ok(!result.includes("git.write"), `${command} -> ${result.join(",")}`);
  }
});

test("git tag que crea o fuerza una etiqueta sigue siendo escritura", () => {
  const commands = [
    "git tag v1.0.0",
    "git tag -a v1.0.0 -m 'release'",
    "git tag -s v1.0.0 -m 'release'",
    "git tag -f v1.0.0",
  ];

  for (const command of commands) {
    const result = caps(command);
    assert.ok(result.includes("git.write"), `${command} -> ${result.join(",")}`);
  }
});

test("git tag -d requiere escritura y borrado", () => {
  const result = caps("git tag -d v1.0.0");
  assert.ok(result.includes("git.write"), result.join(","));
  assert.ok(result.includes("fs.delete"), result.join(","));
});
