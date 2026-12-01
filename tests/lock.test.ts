/*
 * Pruebas del directorio privado del lock de polling.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { isUsablePrivateDirectory } from "../plugins/telegram-bridge-guardian/telegram/infrastructure/lock.ts";

test("solo acepta directorios privados del usuario", () => {
  if (process.platform === "win32") return;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-lock-"));
  const privateDir = path.join(base, "private");
  const publicDir = path.join(base, "public");
  const file = path.join(base, "file");
  const link = path.join(base, "link");
  try {
    fs.mkdirSync(privateDir, { mode: 0o700 });
    fs.mkdirSync(publicDir, { mode: 0o755 });
    fs.writeFileSync(file, "x");
    fs.symlinkSync(privateDir, link, "dir");

    assert.equal(isUsablePrivateDirectory(privateDir), true);
    assert.equal(isUsablePrivateDirectory(publicDir), false);
    assert.equal(isUsablePrivateDirectory(file), false);
    assert.equal(isUsablePrivateDirectory(link), false);
    assert.equal(isUsablePrivateDirectory(path.join(base, "no-existe")), false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
