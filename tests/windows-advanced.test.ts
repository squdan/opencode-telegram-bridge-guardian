/*
 * PowerShell y cmd: parámetros, bloques no verificables y operaciones Windows.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";

const WORKSPACE = String.raw`C:\proyecto`;

function run(command: string) {
  return analyze({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: WORKSPACE,
    platform: "win32",
  });
}

test("PowerShell inspecciona rutas de parámetros y detecta fuera del workspace", () => {
  const result = run(String.raw`Get-Content -Path C:\Users\otro\a.txt`);
  assert.equal(result.dialect, "powershell");
  assert.ok(result.capabilities.includes("fs.read"));
  assert.ok(result.capabilities.includes("outside.workspace"), result.capabilities.join(","));
});

test("Remove-Item con -Path fuera del workspace se deniega", () => {
  const result = run(String.raw`Remove-Item -Path C:\Users\otro\a.txt -Recurse -Force`);
  assert.ok(result.capabilities.includes("fs.delete"), result.capabilities.join(","));
  assert.equal(result.verdict, "deny");
});

test("Copy-Item distingue origen y destino", () => {
  const result = run(String.raw`Copy-Item -Path C:\proyecto\a.txt -Destination C:\Users\otro\b.txt`);
  assert.ok(result.capabilities.includes("fs.read"));
  assert.ok(result.capabilities.includes("fs.write"));
  assert.equal(result.verdict, "deny");
});

test("Invoke-Expression estático se analiza y el dinámico queda unknown", () => {
  const literal = run(String.raw`Invoke-Expression "Get-Content C:\proyecto\a.txt"`);
  assert.ok(literal.capabilities.includes("proc.exec"));
  assert.ok(literal.capabilities.includes("proc.inline"));
  assert.ok(literal.capabilities.includes("fs.read"), literal.capabilities.join(","));

  const dynamic = run("Invoke-Expression $cmd");
  assert.ok(dynamic.capabilities.includes("unknown"), dynamic.capabilities.join(","));
});

test("here-string y EncodedCommand se conservan como unknown", () => {
  const here = run("@'hola'@");
  assert.ok(here.capabilities.includes("unknown"), here.capabilities.join(","));
  const encoded = run("powershell -EncodedCommand SQBFAFgA");
  assert.ok(encoded.capabilities.includes("unknown"), encoded.capabilities.join(","));
  assert.equal(encoded.selection.coverage, 0);
});

test("cmd for y delayed expansion no se interpretan como POSIX", () => {
  const result = run("for %i in (*) do echo %i");
  assert.equal(result.dialect, "cmd");
  assert.ok(result.capabilities.includes("unknown"), result.capabilities.join(","));

  const delayed = run("setlocal enabledelayedexpansion & echo !PATH!");
  assert.equal(delayed.dialect, "cmd");
  assert.ok(delayed.capabilities.includes("unknown"), delayed.capabilities.join(","));
});

test("robocopy /MIR marca borrado además de escritura", () => {
  const result = run(String.raw`robocopy /MIR C:\proyecto C:\proyecto\backup`);
  assert.ok(result.capabilities.includes("fs.write"), result.capabilities.join(","));
  assert.ok(result.capabilities.includes("fs.delete"), result.capabilities.join(","));
});

test("registro y elevación se detectan", () => {
  const registry = run(String.raw`Set-ItemProperty -Path HKLM:\Software\X -Name A -Value 1`);
  assert.ok(registry.capabilities.includes("registry.write"), registry.capabilities.join(","));
  assert.ok(registry.capabilities.includes("system.config"));

  const elevated = run("Start-Process cmd -Verb RunAs");
  assert.ok(elevated.capabilities.includes("proc.privileged"), elevated.capabilities.join(","));
  assert.equal(elevated.verdict, "deny");
});
