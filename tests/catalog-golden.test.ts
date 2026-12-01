/*
 * Corpus dorado del catálogo por plataforma.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { analyze } from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";

const WIN = String.raw`C:\proyecto`;

function posixWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "guardian-golden-"));
}

test("POSIX: lectura simple es allow", (t) => {
  const workspace = posixWorkspace();
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const result = analyze({
    action: "bash",
    command: "cat README.md",
    resources: [],
    workspaceRoot: workspace,
    platform: "linux",
  });
  assert.ok(result.capabilities.includes("fs.read"));
  assert.equal(result.verdict, "allow");
});

test("POSIX: git status es solo lectura", (t) => {
  const workspace = posixWorkspace();
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const result = analyze({
    action: "bash",
    command: "git status --short",
    resources: [],
    workspaceRoot: workspace,
    platform: "linux",
  });
  assert.ok(result.capabilities.includes("git.read"));
  assert.ok(!result.capabilities.includes("git.write"));
});

test("POSIX: rm -rf / se deniega", (t) => {
  const workspace = posixWorkspace();
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const result = analyze({
    action: "bash",
    command: "rm -rf /",
    resources: [],
    workspaceRoot: workspace,
    platform: "linux",
  });
  assert.equal(result.verdict, "deny");
});

test("Windows: dir es lectura y no unknown", () => {
  const result = analyze({
    action: "bash",
    command: `dir ${WIN}`,
    resources: [],
    workspaceRoot: WIN,
    platform: "win32",
  });
  assert.ok(result.capabilities.includes("fs.read"));
  assert.ok(!result.capabilities.includes("unknown"), result.capabilities.join(","));
});

test("Windows: Remove-Item es borrado", () => {
  const result = analyze({
    action: "bash",
    command: String.raw`powershell -Command "Remove-Item C:\proyecto\a.txt"`,
    resources: [],
    workspaceRoot: WIN,
    platform: "win32",
  });
  assert.ok(result.capabilities.includes("fs.delete"), result.capabilities.join(","));
  assert.ok(result.capabilities.includes("proc.exec"));
});
