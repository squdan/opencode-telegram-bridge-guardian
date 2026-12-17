/*
 * Pruebas de contención de rutas: ~, cwd, ../, absolutas y symlinks.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  isOutsideWorkspacePath,
  recommendPermission,
  type PermissionRecommendation,
} from "../plugins/telegram-bridge-guardian/opencode/policy/permission-risk.ts";
import { analyzeCapabilities } from "../plugins/telegram-bridge-guardian/opencode/policy/capabilities.ts";

function recommend(
  command: string,
  options: {
    workspaceRoot?: string;
    safeRoots?: string[];
    cwd?: string;
    action?: string;
    resources?: string[];
  } = {},
): PermissionRecommendation {
  const workspaceRoot = options.workspaceRoot || "/tmp/guardian-workspace";
  return recommendPermission({
    action: options.action || "bash",
    command,
    resources: options.resources || [],
    savePatterns: [],
    hasExplicitSavePatterns: true,
    savePatternsSafe: true,
    workspaceRoot,
    safeRoots: options.safeRoots,
    cwd: options.cwd,
  });
}

test("~ y ~usuario se consideran fuera del workspace", () => {
  const root = "/tmp/guardian-workspace";
  assert.equal(isOutsideWorkspacePath("~", root), true);
  assert.equal(isOutsideWorkspacePath("~/notas.txt", root), true);
  assert.equal(isOutsideWorkspacePath("~usuario/notas.txt", root), true);
  assert.equal(isOutsideWorkspacePath("README.md", root), false);
  assert.equal(isOutsideWorkspacePath("src/index.ts", root), false);
  assert.equal(isOutsideWorkspacePath("../fuera", root), true);
});

test("detecta symlinks que escapan del workspace", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-path-"));
  const root = path.join(base, "workspace");
  const outside = path.join(base, "outside");
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, "notas.txt"), "no");
  try {
    fs.symlinkSync(outside, path.join(root, "link"), "dir");
    assert.equal(isOutsideWorkspacePath("link/secreto.txt", root), true);
    assert.equal(isOutsideWorkspacePath("link", root), true);
    assert.equal(isOutsideWorkspacePath("dentro.txt", root), false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("cat ~/... no se recomienda always y las capacidades marcan outside", () => {
  assert.notEqual(recommend("cat ~/notas.txt").decision, "always");
  const caps = analyzeCapabilities({
    action: "bash",
    command: "cat ~/notas.txt",
    resources: [],
    workspaceRoot: "/tmp/guardian-workspace",
  }).capabilities;
  assert.ok(caps.includes("outside.workspace"));
});

test("lecturas y escrituras con ~ o symlink no son autoaprobables", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-path-"));
  const outside = path.join(root, "..", "guardian-outside");
  fs.mkdirSync(outside, { recursive: true });
  fs.symlinkSync(outside, path.join(root, "link"), "dir");
  try {
    const read = recommend("cat ~/notas.txt", { workspaceRoot: root });
    assert.notEqual(read.decision, "always");
    const write = recommend("cp f ~/backup/", { workspaceRoot: root });
    assert.equal(write.decision, "deny");
    const chmod = recommend("chmod -R 777 ~", { workspaceRoot: root });
    assert.equal(chmod.decision, "deny");
    const resourceRead = recommend("", {
      workspaceRoot: root,
      action: "read",
      resources: ["~/notas.txt"],
    });
    assert.equal(resourceRead.decision, "deny");
    const symlinkRead = recommend("cat link/secreto.txt", { workspaceRoot: root });
    assert.notEqual(symlinkRead.decision, "always");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("cwd fuera del workspace bloquea la recomendación", () => {
  assert.equal(
    recommend("cat README.md", { cwd: "~" }).decision,
    "deny",
  );
  assert.equal(
    recommend("cat README.md", { cwd: "/tmp/guardian-workspace" }).decision,
    "always",
  );
  const caps = analyzeCapabilities({
    action: "bash",
    command: "cat README.md",
    resources: [],
    workspaceRoot: "/tmp/guardian-workspace",
    cwd: "~",
  }).capabilities;
  assert.ok(caps.includes("outside.workspace"));
});

test("escrituras amplias con comodines o chmod recursivo no son autoaprobables", () => {
  assert.equal(recommend("cp * destino").risk, "alto");
  assert.equal(recommend("mv * destino").risk, "alto");
  assert.equal(recommend("chmod -R 777 .").risk, "alto");
  assert.equal(recommend("chown -R usuario .").risk, "alto");

  const caps = analyzeCapabilities({
    action: "bash",
    command: "chmod -R 777 .",
    resources: [],
    workspaceRoot: "/tmp/guardian-workspace",
  }).capabilities;
  assert.ok(caps.includes("fs.write"));
  assert.ok(caps.includes("unknown"));

  const wildcard = analyzeCapabilities({
    action: "bash",
    command: 'cp "*.txt" destino',
    resources: [],
    workspaceRoot: "/tmp/guardian-workspace",
  }).capabilities;
  assert.ok(wildcard.includes("unknown"));
});

test("las rutas seguras amplían el workspace sin rebajar el resto de capacidades", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-safe-policy-"));
  const workspace = path.join(base, "workspace");
  const safe = path.join(base, "safe");
  const outside = path.join(base, "outside");
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(safe, { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  try {
    const safeFile = path.join(safe, "proyecto", "README.md");
    const read = recommend(`cat ${safeFile}`, { workspaceRoot: workspace, safeRoots: [safe] });
    assert.equal(read.decision, "always");
    assert.equal(read.risk, "bajo");

    const write = recommend(`cp f ${path.join(safe, "destino.txt")}`, {
      workspaceRoot: workspace,
      safeRoots: [safe],
    });
    assert.equal(write.decision, "once");
    assert.equal(write.risk, "medio");

    const remove = recommend(`rm -rf ${path.join(safe, "proyecto")}`, {
      workspaceRoot: workspace,
      safeRoots: [safe],
    });
    assert.equal(remove.decision, "once");
    assert.equal(remove.risk, "alto");

    const secret = recommend(`cat ${path.join(safe, ".env")}`, {
      workspaceRoot: workspace,
      safeRoots: [safe],
    });
    assert.equal(secret.decision, "deny");
    assert.equal(secret.risk, "crítico");

    const external = recommend(`cat ${path.join(outside, "notas.txt")}`, {
      workspaceRoot: workspace,
      safeRoots: [safe],
    });
    assert.notEqual(external.decision, "always");
    assert.match(external.reason, /fuera del workspace/i);

    const caps = analyzeCapabilities({
      action: "bash",
      command: `cat ${safeFile}`,
      resources: [],
      workspaceRoot: workspace,
      safeRoots: [safe],
    }).capabilities;
    assert.ok(caps.includes("fs.read"));
    assert.ok(!caps.includes("outside.workspace"));

    const outsideCaps = analyzeCapabilities({
      action: "bash",
      command: `cat ${path.join(outside, "notas.txt")}`,
      resources: [],
      workspaceRoot: workspace,
      safeRoots: [safe],
    }).capabilities;
    assert.ok(outsideCaps.includes("outside.workspace"));

    const cwd = recommend(`cat README.md`, {
      workspaceRoot: workspace,
      safeRoots: [safe],
      cwd: safe,
    });
    assert.equal(cwd.decision, "always");
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("/dev/null y las duplicaciones de file descriptor no son escrituras", () => {
  assert.notEqual(recommend("npm test >/dev/null").decision, "deny");
  assert.notEqual(recommend("npm test 2>/dev/null").decision, "deny");
  assert.equal(recommend("echo hola 2>&1").decision, "always");
  assert.equal(recommend("cat README.md 2>&1").decision, "always");

  const caps = analyzeCapabilities({
    action: "bash",
    command: "npm test >/dev/null 2>&1",
    resources: [],
    workspaceRoot: "/tmp/guardian-workspace",
  }).capabilities;
  assert.ok(!caps.includes("fs.write"));
  assert.ok(!caps.includes("outside.workspace"));
});

test("external_directory sin ruta verificable no puede autoaprobarse por unknown", () => {
  const dynamic = analyzeCapabilities({
    action: "external_directory",
    command: "",
    resources: ["/tmp/*"],
    workspaceRoot: "/tmp/guardian-workspace",
  }).capabilities;
  assert.ok(dynamic.includes("unknown"));
  assert.ok(dynamic.includes("outside.workspace"));

  const missing = analyzeCapabilities({
    action: "external_directory",
    command: "",
    resources: [],
    workspaceRoot: "/tmp/guardian-workspace",
  }).capabilities;
  assert.ok(missing.includes("unknown"));
  assert.ok(missing.includes("outside.workspace"));
});

test("cd dentro de workspace o ruta segura no se deniega; fuera sí", () => {
  const safeDir = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-cd-safe-"));
  assert.equal(
    recommend("cd /tmp/guardian-workspace && cat README.md").decision,
    "once",
  );
  assert.equal(
    recommend(`cd ${safeDir} && cat README.md`, {
      safeRoots: [safeDir],
    }).decision,
    "once",
  );
  assert.equal(recommend("cd /etc && cat passwd").decision, "deny");
  assert.equal(recommend("cd").risk, "alto");
});
