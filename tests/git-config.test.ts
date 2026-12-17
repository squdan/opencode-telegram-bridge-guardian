/*
 * Configuración de Git: consultar no debe confundirse con escribir.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";

const WORKSPACE = "/tmp/opencode/guardian-workspace";

function caps(command: string) {
  // El catálogo es independiente del shell. Fijar POSIX evita que un runner
  // Linux con PowerShell instalado cambie el dialecto por variables de entorno.
  return analyze({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: WORKSPACE,
    platform: "linux",
    dialect: "posix",
  }).capabilities;
}

test("git config de lectura no se clasifica como escritura", () => {
  const commands = [
    "git config --get user.name",
    "git config --global --get user.email",
    "git config --local --get user.name",
    "git config user.name",
    "git config --get-all user.email",
    "git config --get-regexp '^user\\.'",
    "git config --get-urlmatch http.https://example.com.proxy",
    "git config --get core.hooksPath",
  ];

  for (const command of commands) {
    const result = caps(command);
    assert.ok(result.includes("git.read"), `${command} -> ${result.join(",")}`);
    assert.ok(!result.includes("system.config"), `${command} -> ${result.join(",")}`);
    assert.ok(!result.includes("git.write"), `${command} -> ${result.join(",")}`);
  }
});

test("git config de lectura de claves sensibles exige secrets.read", () => {
  const commands = [
    "git config --get credential.helper",
    "git config --get remote.origin.url",
    "git config --get core.sshCommand",
    "git config --get-regexp 'credential'",
    "git config --get-urlmatch http.https://example.com.proxy",
  ];

  for (const command of commands) {
    const result = caps(command);
    assert.ok(result.includes("git.read"), `${command} -> ${result.join(",")}`);
    assert.ok(result.includes("secrets.read"), `${command} -> ${result.join(",")}`);
    assert.ok(!result.includes("system.config"), `${command} -> ${result.join(",")}`);
  }
});

test("git config --list es lectura de configuración y no lectura de secretos por sí sola", () => {
  for (const command of ["git config --list", "git config -l", "git config --list --show-origin"]) {
    const result = caps(command);
    assert.ok(result.includes("git.read"), `${command} -> ${result.join(",")}`);
    assert.ok(!result.includes("secrets.read"), `${command} -> ${result.join(",")}`);
    assert.ok(!result.includes("system.config"), `${command} -> ${result.join(",")}`);
  }
});

test("git config que escribe sigue siendo system.config", () => {
  const commands = [
    'git config user.name "X"',
    'git config --global user.email "x"',
    "git config --unset user.name",
    "git config --add user.name X",
    "git config --replace-all user.name X",
    "git config --rename-section old new",
    "git config --remove-section old",
    "git config --edit",
  ];

  for (const command of commands) {
    const result = caps(command);
    assert.ok(result.includes("system.config"), `${command} -> ${result.join(",")}`);
    assert.ok(!result.includes("git.read"), `${command} -> ${result.join(",")}`);
  }
});

test("git switch sigue siendo escritura", () => {
  const result = caps("git switch feature/fix-1");
  assert.ok(result.includes("git.write"), result.join(","));
  assert.ok(!result.includes("git.read"), result.join(","));
});
