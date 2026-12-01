/*
 * Pruebas de GUARDIAN_SAFE_PATHS: parseo, normalización y contención.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  isInsideRoot,
  normalizeConfiguredPath,
  parseSafePathList,
  resolveSafeRoots,
} from "../plugins/telegram-bridge-guardian/shared/safe-paths.ts";
import { isOutsideWorkspacePath } from "../plugins/telegram-bridge-guardian/opencode/policy/permission-risk.ts";
import { WSL_PATH_SEMANTICS } from "../plugins/telegram-bridge-guardian/command-analysis/paths/semantics.ts";

test("parsea listas separadas por comas o saltos de línea", () => {
  assert.deepEqual(parseSafePathList(" /tmp/a , /tmp/b\n/tmp/c "), [
    "/tmp/a",
    "/tmp/b",
    "/tmp/c",
  ]);
  assert.deepEqual(parseSafePathList(""), []);
  assert.deepEqual(parseSafePathList(undefined), []);
});

test("normalizeConfiguredPath rechaza ~ en lugar de tratarlo como relativo", () => {
  const result = normalizeConfiguredPath("~/reports");
  assert.ok(result.error);
  assert.match(result.error!, /absoluta|~|no se expande/i);
});

test("ignora rutas relativas, ~, comodines intermedios, raíces y archivos", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-safe-config-"));
  const valid = path.join(base, "safe");
  const file = path.join(base, "archivo.txt");
  fs.mkdirSync(valid, { recursive: true });
  fs.writeFileSync(file, "no es un directorio");
  try {
    const result = resolveSafeRoots([
      "relativa/ruta",
      "~/scratch",
      path.join(base, "*", "sub"),
      "/",
      file,
      valid,
    ]);
    assert.deepEqual(result.roots, [fs.realpathSync(valid)]);
    assert.equal(result.ignored.length, 5);
    assert.match(
      result.ignored.map((item) => item.reason).join(" "),
      /absoluta|~|comodines|solo se permite|raíz|directorio/i,
    );
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("acepta un * final como base recursiva", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-safe-wildcard-"));
  const workspace = path.join(base, "workspace");
  const safe = path.join(base, "safe");
  const nested = path.join(safe, "proyecto", "sub", "archivo.txt");
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(path.dirname(nested), { recursive: true });
  fs.writeFileSync(nested, "ok");
  try {
    const result = resolveSafeRoots([`${safe}${path.sep}*`], { workspaceRoot: workspace });
    assert.deepEqual(result.roots, [fs.realpathSync(safe)]);
    assert.equal(result.ignored.length, 0);
    assert.equal(isOutsideWorkspacePath(nested, workspace, result.roots), false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("normaliza una ruta de unidad de Windows sin depender de que exista", () => {
  if (process.platform === "win32" || !fs.existsSync("/mnt/c")) return;
  assert.deepEqual(normalizeConfiguredPath("C:\\proyecto\\datos"), {
    value: "/mnt/c/proyecto/datos",
  });
});

test("en WSL normaliza C:\\... a /mnt/c/... y rechaza UNC", () => {
  if (process.platform === "win32" || !fs.existsSync("/mnt/c")) return;
  const windows = resolveSafeRoots(["C:\\proyecto\\*"], {
    workspaceRoot: "/mnt/c/proyecto/opencode-telegram-bridge-guardian",
  });
  assert.deepEqual(windows.roots, ["/mnt/c/proyecto"]);
  assert.equal(windows.ignored.length, 0);

  const unc = resolveSafeRoots(["\\\\WSL$\\\\Ubuntu\\\\home\\\\*"]);
  assert.deepEqual(unc.roots, []);
  assert.match(unc.ignored[0].reason, /UNC|ruta nativa de WSL/i);
});

test("no amplía una ruta segura inexistente a su directorio padre", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-safe-"));
  const workspace = path.join(base, "workspace");
  const missing = path.join(base, "missing");
  const sibling = path.join(base, "otro");
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(sibling, { recursive: true });
  try {
    assert.equal(isOutsideWorkspacePath(sibling, workspace, [missing]), true);
    assert.equal(isOutsideWorkspacePath(path.join(missing, "archivo"), workspace, [missing]), true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("WSL también resuelve symlinks nativos que escapan de la ruta segura", () => {
  if (process.platform === "win32") return;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-safe-wsl-"));
  const workspace = path.join(base, "workspace");
  const safe = path.join(base, "safe");
  const outside = path.join(base, "outside");
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(safe, { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  try {
    fs.symlinkSync(outside, path.join(safe, "link"), "dir");
    assert.equal(
      isOutsideWorkspacePath(
        path.join(safe, "link", "secreto.txt"),
        workspace,
        [safe],
        WSL_PATH_SEMANTICS,
      ),
      true,
    );
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("la contención respeta symlinks que escapan de la ruta segura", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-safe-"));
  const workspace = path.join(base, "workspace");
  const safe = path.join(base, "safe");
  const outside = path.join(base, "outside");
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(safe, { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  try {
    fs.symlinkSync(outside, path.join(safe, "link"), "dir");
    assert.equal(isInsideRoot(path.join(safe, "proyecto"), safe), true);
    assert.equal(
      isOutsideWorkspacePath(path.join(safe, "proyecto", "README.md"), workspace, [safe]),
      false,
    );
    assert.equal(
      isOutsideWorkspacePath(path.join(safe, "link", "secreto.txt"), workspace, [safe]),
      true,
    );
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
