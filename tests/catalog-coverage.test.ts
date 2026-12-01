/*
 * Cobertura mínima del catálogo por plataforma.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * No pretende enumerar todos los comandos: fija las aplicaciones habituales
 * del desarrollo para que una reorganización no las elimine sin que falle un
 * test. Si una aplicación deja de resolver, se añade su spec o se justifica.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  catalogErrors,
  commandRegistry,
} from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";

const LINUX_APPS = [
  "git",
  "docker",
  "kubectl",
  "helm",
  "terraform",
  "aws",
  "gh",
  "npm",
  "npx",
  "pnpm",
  "yarn",
  "pip",
  "uv",
  "poetry",
  "pytest",
  "vitest",
  "playwright",
  "cypress",
  "java",
  "javac",
  "mvn",
  "mvnw",
  "gradle",
  "gradlew",
  "sbt",
  "go",
  "cargo",
  "dotnet",
  "make",
  "cmake",
  "gcc",
  "ssh",
  "curl",
  "wget",
  "tar",
  "zip",
  "unzip",
  "jq",
  "rg",
  "nmap",
  "apt",
];

const WINDOWS_APPS = [
  "git",
  "docker",
  "npm",
  "node",
  "python",
  "pip",
  "java",
  "javac",
  "mvn",
  "mvnw",
  "gradle",
  "gradlew",
  "sbt",
  "dotnet",
  "msbuild",
  "reg",
  "robocopy",
  "taskkill",
  "setx",
  "winget",
  "choco",
  "scoop",
];

const POWERSHELL_APPS = [
  "get-childitem",
  "get-content",
  "set-content",
  "remove-item",
  "invoke-webrequest",
  "start-process",
  "get-process",
  "stop-process",
];

const DARWIN_APPS = ["open", "defaults", "diskutil", "pbcopy", "pbpaste", "brew", "osascript"];

test("las aplicaciones habituales resuelven en Linux, Windows, PowerShell y macOS", () => {
  assert.deepEqual(catalogErrors(), []);
  for (const id of LINUX_APPS) {
    assert.ok(commandRegistry.resolve(id, "linux", "posix"), `Linux: ${id}`);
  }
  for (const id of WINDOWS_APPS) {
    assert.ok(commandRegistry.resolve(id, "win32", "cmd"), `Windows: ${id}`);
  }
  for (const id of POWERSHELL_APPS) {
    assert.ok(commandRegistry.resolve(id, "linux", "pwsh"), `PowerShell: ${id}`);
  }
  for (const id of DARWIN_APPS) {
    assert.ok(commandRegistry.resolve(id, "darwin", "posix"), `macOS: ${id}`);
  }
});

test("los comandos nativos no resuelven en la plataforma equivocada", () => {
  assert.equal(commandRegistry.resolve("reg", "linux", "posix"), undefined);
  assert.equal(commandRegistry.resolve("robocopy", "darwin", "posix"), undefined);
  assert.equal(commandRegistry.resolve("get-childitem", "linux", "bash"), undefined);
  assert.equal(commandRegistry.resolve("open", "linux", "posix"), undefined);
  assert.equal(commandRegistry.resolve("apt", "darwin", "posix"), undefined);
  assert.equal(commandRegistry.resolve("apt", "win32", "cmd"), undefined);
  assert.equal(commandRegistry.resolve("brew", "win32", "cmd"), undefined);
  assert.equal(commandRegistry.resolve("systemctl", "darwin", "posix"), undefined);
  assert.equal(commandRegistry.resolve("systemctl", "win32", "cmd"), undefined);
  assert.equal(commandRegistry.resolve("journalctl", "darwin", "posix"), undefined);
  assert.equal(commandRegistry.resolve("ip", "win32", "cmd"), undefined);
  assert.equal(commandRegistry.resolve("find", "win32", "cmd"), undefined);
  assert.equal(commandRegistry.resolve("rm", "win32", "cmd"), undefined);
  assert.equal(commandRegistry.resolve("chmod", "win32", "cmd"), undefined);
  assert.equal(commandRegistry.resolve("cp", "win32", "cmd"), undefined);
  assert.equal(commandRegistry.resolve("osascript", "linux", "posix"), undefined);
  assert.equal(commandRegistry.resolve("cmd", "linux", "posix"), undefined);
  assert.equal(commandRegistry.resolve("sudo", "win32", "cmd"), undefined);
  assert.equal(commandRegistry.resolve("timeout", "win32", "cmd"), undefined);
  assert.equal(commandRegistry.resolve("kill", "win32", "cmd"), undefined);
  assert.equal(commandRegistry.resolve("bash", "win32", "cmd"), undefined);

  assert.ok(commandRegistry.resolve("rm", "linux", "posix"));
  assert.ok(commandRegistry.resolve("cp", "msys", "posix"));
  assert.ok(commandRegistry.resolve("cmd", "win32", "cmd"));
  assert.ok(commandRegistry.resolve("osascript", "darwin", "posix"));
  assert.ok(commandRegistry.resolve("powershell", "linux", "pwsh"));
});
