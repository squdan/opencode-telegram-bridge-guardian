/*
 * Expansión de variables de entorno que contienen rutas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";
import { expandEnvPath } from "../plugins/telegram-bridge-guardian/command-analysis/paths/env-paths.ts";

const POSIX_WORKSPACE = "/work/project";
const HOME = "/work/project/home";

function run(command: string, options: { platform?: string; shell?: string; safeRoots?: string[] } = {}) {
  return analyze({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: POSIX_WORKSPACE,
    safeRoots: options.safeRoots || [HOME],
    platform: options.platform || "linux",
    shell: options.shell || "bash",
    env: {
      HOME,
      USERPROFILE: "C:\\Users\\dev",
      CUSTOM_ROOT: `${POSIX_WORKSPACE}/custom`,
      CUSTOM_SECRET: `${HOME}/.ssh`,
      UNKNOWN_VAR: undefined,
      API_TOKEN: "synthetic-value",
    },
    home: HOME,
  });
}

test("expande variables de ruta conocidas y rechaza secretos y dinámicos", () => {
  assert.deepEqual(expandEnvPath("$HOME/.local/bin", { env: { HOME }, home: HOME }), {
    ok: true,
    value: `${HOME}/.local/bin`,
    variables: ["HOME"],
  });
  assert.deepEqual(expandEnvPath("~/.config", { env: { HOME }, home: HOME }), {
    ok: true,
    value: `${HOME}/.config`,
    variables: [],
  });
  assert.deepEqual(expandEnvPath("%USERPROFILE%\\bin", { env: { USERPROFILE: "C:\\Users\\dev" } }), {
    ok: true,
    value: "C:\\Users\\dev\\bin",
    variables: ["USERPROFILE"],
  });
  assert.equal(expandEnvPath("$CUSTOM_ROOT/bin", { env: { CUSTOM_ROOT: `${POSIX_WORKSPACE}/custom` } }).ok, true);
  assert.deepEqual(expandEnvPath("$API_TOKEN", { env: { API_TOKEN: "synthetic-value" } }), {
    ok: false,
    reason: "secret",
    variable: "API_TOKEN",
  });
  assert.deepEqual(expandEnvPath("$UNKNOWN_VAR/bin", { env: {} }), {
    ok: false,
    reason: "unresolved",
    variable: "UNKNOWN_VAR",
  });
  assert.deepEqual(expandEnvPath("$PATH", { env: {} }), { ok: false, reason: "path-list" });
  assert.deepEqual(expandEnvPath("$(pwd)/bin", { env: {} }), { ok: false, reason: "dynamic" });
  assert.deepEqual(expandEnvPath("~root/secret", { env: { HOME }, home: HOME }), {
    ok: false,
    reason: "unresolved",
  });
  assert.deepEqual(expandEnvPath("${HOME:-/tmp}", { env: { HOME }, home: HOME }), {
    ok: false,
    reason: "unresolved",
  });
});

test("PATH con $HOME no degrada a unknown y conserva las capacidades del comando", () => {
  const result = run('PATH="$HOME/.local/node/bin:$PATH" npm test');
  assert.ok(!result.capabilities.includes("unknown"), result.capabilities.join(","));
  assert.ok(result.capabilities.includes("tests"), result.capabilities.join(","));
  assert.ok(!result.capabilities.includes("env.path"), result.capabilities.join(","));
  assert.ok(!result.recommendation.signals.some((signal) => /dinámica/i.test(signal)));
});

test("la validación completa con PATH no produce unknown", () => {
  const result = run(
    'PATH="$HOME/.local/node/bin:$PATH" npm run check && npm run check:tests && npm test',
  );
  assert.ok(!result.capabilities.includes("unknown"), result.capabilities.join(","));
  assert.ok(result.capabilities.includes("tests"), result.capabilities.join(","));
  assert.ok(!result.capabilities.includes("env.path"), result.capabilities.join(","));
});

test("PATH con variable sensible no se expande y se marca como secreto", () => {
  const result = run('PATH="$API_TOKEN:$PATH" npm test');
  assert.ok(result.capabilities.includes("secrets.read"), result.capabilities.join(","));
  assert.equal(result.verdict, "deny");
});

test("PATH con variable desconocida sigue siendo unknown", () => {
  const result = run('PATH="$UNKNOWN_VAR/bin:$PATH" npm test');
  assert.ok(result.capabilities.includes("unknown"), result.capabilities.join(","));
  assert.ok(result.capabilities.includes("tests"), result.capabilities.join(","));
});

test("PATH fuera de las rutas permitidas exige revisión de toolchain", () => {
  const result = run('PATH="/tmp/evil:$PATH" npm test');
  assert.ok(result.capabilities.includes("env.path"), result.capabilities.join(","));
});

test("cd y lecturas con $HOME se resuelven y no producen unknown", () => {
  const cd = run("cd $HOME/docs");
  assert.ok(!cd.capabilities.includes("unknown"), cd.capabilities.join(","));
  assert.ok(cd.capabilities.includes("fs.read"), cd.capabilities.join(","));

  const read = run("cat $HOME/notes.txt");
  assert.ok(!read.capabilities.includes("unknown"), read.capabilities.join(","));
  assert.ok(read.capabilities.includes("fs.read"), read.capabilities.join(","));
});

test("una variable no sensible puede expandirse a una ruta secreta", () => {
  const result = run("cat $CUSTOM_SECRET/id_rsa");
  assert.ok(result.capabilities.includes("secrets.read"), result.capabilities.join(","));
  assert.equal(result.verdict, "deny");
});

test("Windows expande %USERPROFILE% y $env:VAR en PATH", () => {
  const result = run('PATH="%USERPROFILE%\\bin;%PATH%" npm test', {
    platform: "win32",
    shell: "cmd",
  });
  assert.ok(!result.capabilities.includes("unknown"), result.capabilities.join(","));
  assert.ok(result.capabilities.includes("tests"), result.capabilities.join(","));
});
