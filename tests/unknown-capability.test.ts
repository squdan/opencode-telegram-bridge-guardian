/*
 * Un comando reconocido conserva su capacidad aunque parte del contenido no
 * se pueda analizar.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";

const WORKSPACE = "/tmp/opencode/guardian-workspace";

function run(command: string) {
  return analyze({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: WORKSPACE,
    platform: "linux",
    shell: "bash",
  });
}

test("un subcomando desconocido no oculta la capacidad del comando detectado", () => {
  const docker = run("docker subcomando-inexistente");
  assert.ok(docker.capabilities.includes("unknown"), docker.capabilities.join(","));
  assert.ok(docker.capabilities.includes("proc.exec"), docker.capabilities.join(","));

  const env = run("env FOO=1 comando-inexistente");
  assert.ok(env.capabilities.includes("unknown"), env.capabilities.join(","));
  assert.ok(env.capabilities.includes("proc.exec"), env.capabilities.join(","));

  const timeout = run("timeout 5 comando-inexistente");
  assert.ok(timeout.capabilities.includes("unknown"), timeout.capabilities.join(","));
  assert.ok(timeout.capabilities.includes("proc.exec"), timeout.capabilities.join(","));

  const terraform = run("terraform subcomando-inexistente");
  assert.ok(terraform.capabilities.includes("unknown"), terraform.capabilities.join(","));
  assert.ok(terraform.capabilities.includes("runtime"), terraform.capabilities.join(","));
});

test("un script npm no declarado conserva runtime", () => {
  const result = analyze({
    action: "bash",
    command: "npm run tarea-inexistente",
    resources: [],
    workspaceRoot: WORKSPACE,
    platform: "linux",
    shell: "bash",
    projectScripts: {},
    projectScriptsKnown: true,
  });
  assert.ok(result.capabilities.includes("unknown"), result.capabilities.join(","));
  assert.ok(result.capabilities.includes("runtime"), result.capabilities.join(","));
});

test("un wrapper sin comando delegado no añade proc.exec", () => {
  const env = run("env");
  assert.ok(!env.capabilities.includes("proc.exec"), env.capabilities.join(","));
});
