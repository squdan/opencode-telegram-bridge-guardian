/*
 * Operaciones de Git: lectura, escritura y credenciales.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";

const WORKSPACE = "/tmp/opencode/guardian-workspace";

function analyzeCommand(command: string) {
  return analyze({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: WORKSPACE,
    platform: "linux",
    dialect: "posix",
  });
}

test("las lecturas de worktree, reflog, stash y notas son git.read", () => {
  const commands = [
    "git worktree list",
    "git worktree list --porcelain",
    "git reflog",
    "git reflog --date=iso",
    "git reflog show HEAD",
    "git stash list",
    "git stash show stash@{0}",
    "git notes list",
    "git notes show HEAD",
  ];
  for (const command of commands) {
    const result = analyzeCommand(command);
    assert.ok(result.capabilities.includes("git.read"), `${command} -> ${result.capabilities.join(",")}`);
    assert.ok(!result.capabilities.includes("git.write"), `${command} -> ${result.capabilities.join(",")}`);
    assert.ok(!result.capabilities.includes("unknown"), `${command} -> ${result.capabilities.join(",")}`);
  }
});

test("las escrituras de Git siguen siendo git.write", () => {
  const commands = [
    "git worktree add ../otro",
    "git worktree remove ../otro",
    "git worktree prune",
    "git reflog delete HEAD@{0}",
    "git reflog expire --all",
    "git stash",
    "git stash pop",
    "git stash drop",
    "git stash clear",
    "git notes add -m nota",
    "git notes remove HEAD",
    "git switch otra-rama",
    "git apply cambios.patch",
  ];
  for (const command of commands) {
    const result = analyzeCommand(command);
    assert.ok(
      result.capabilities.includes("git.write") || result.verdict === "deny",
      `${command} -> ${result.capabilities.join(",")} verdict=${result.verdict}`,
    );
  }
});

test("los metadatos de .git no son secretos salvo credenciales explícitas", () => {
  const metadata = ["du -sh .git", "ls -la .git/hooks", "git count-objects -vH"];
  for (const command of metadata) {
    const result = analyzeCommand(command);
    assert.ok(!result.capabilities.includes("secrets.read"), `${command} -> ${result.capabilities.join(",")}`);
  }
  for (const command of ["cat .git/config", "cat ~/.git-credentials", "git config --get credential.helper"]) {
    const result = analyzeCommand(command);
    assert.ok(
      result.capabilities.includes("secrets.read"),
      `${command} -> ${result.capabilities.join(",")}`,
    );
  }
});

test("una tubería POSIX no empata con Nushell", () => {
  const result = analyzeCommand("git log --oneline | head -5");
  assert.equal(result.dialect, "posix");
  assert.ok(result.capabilities.includes("git.read"), result.capabilities.join(","));
  assert.ok(!result.capabilities.includes("unknown"), result.capabilities.join(","));
});
