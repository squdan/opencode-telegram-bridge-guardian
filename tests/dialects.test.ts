/*
 * Pruebas de dialectos y rutas por plataforma.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";
import {
  POSIX_PATH_SEMANTICS,
  WIN32_PATH_SEMANTICS,
  pathSemanticsFor,
} from "../plugins/telegram-bridge-guardian/command-analysis/paths/semantics.ts";

const WIN_WORKSPACE = String.raw`C:\proyecto`;
const POSIX_WORKSPACE = "/home/usuario/proyecto";

test("las rutas Windows no se interpretan como POSIX", () => {
  assert.equal(WIN32_PATH_SEMANTICS.isAbsolute(String.raw`C:\proyecto\a.txt`), true);
  assert.equal(POSIX_PATH_SEMANTICS.isAbsolute(String.raw`C:\proyecto\a.txt`), false);
  assert.equal(pathSemanticsFor("win32").id, "win32");
  assert.equal(pathSemanticsFor("linux").id, "posix");
});

test("un comando Windows se analiza con su catálogo y dialecto", () => {
  const result = analyze({
    action: "bash",
    command: String.raw`dir C:\proyecto`,
    resources: [],
    workspaceRoot: WIN_WORKSPACE,
    platform: "win32",
  });
  assert.ok(result.capabilities.includes("fs.read"), result.capabilities.join(","));
  assert.equal(result.dialect, "cmd");
});

test("una lectura Windows fuera del workspace se marca como tal", () => {
  const result = analyze({
    action: "bash",
    command: String.raw`type C:\Users\otro\datos.txt`,
    resources: [],
    workspaceRoot: WIN_WORKSPACE,
    platform: "win32",
  });
  assert.ok(result.capabilities.includes("fs.read"));
  assert.ok(result.capabilities.includes("outside.workspace"), result.capabilities.join(","));
});

test("PowerShell inline usa el dialecto y el catálogo de cmdlets", () => {
  const result = analyze({
    action: "bash",
    command: String.raw`powershell -Command "Get-Content C:\proyecto\a.txt"`,
    resources: [],
    workspaceRoot: WIN_WORKSPACE,
    platform: "win32",
  });
  assert.ok(result.capabilities.includes("proc.exec"));
  assert.ok(result.capabilities.includes("fs.read"), result.capabilities.join(","));
});

test("cmd /c delega en el dialecto cmd y detecta borrado", () => {
  const result = analyze({
    action: "bash",
    command: String.raw`cmd /c "del C:\proyecto\a.txt"`,
    resources: [],
    workspaceRoot: WIN_WORKSPACE,
    platform: "win32",
  });
  assert.ok(result.capabilities.includes("proc.exec"));
  assert.ok(result.capabilities.includes("fs.delete"), result.capabilities.join(","));
});

test("un comando Windows no se aplica en Linux", () => {
  const result = analyze({
    action: "bash",
    command: "dir /tmp",
    resources: [],
    workspaceRoot: POSIX_WORKSPACE,
    platform: "linux",
  });
  assert.ok(result.capabilities.includes("unknown"), result.capabilities.join(","));
});

test("un comando POSIX sigue funcionando en Windows sin unknown añadido", () => {
  const result = analyze({
    action: "bash",
    command: "git status --short",
    resources: [],
    workspaceRoot: WIN_WORKSPACE,
    platform: "win32",
  });
  assert.ok(result.capabilities.includes("git.read"), result.capabilities.join(","));
  assert.ok(!result.capabilities.includes("unknown"), result.capabilities.join(","));
});
