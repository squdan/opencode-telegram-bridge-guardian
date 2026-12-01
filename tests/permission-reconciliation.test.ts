/*
 * Pruebas de reconciliación de tarjetas de permiso locales.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { shouldKeepLocalPermission } from "../plugins/telegram-bridge-guardian/opencode/services/session-tree.service.ts";

test("una tarjeta sin enviar nunca se retira por una lista vacía", () => {
  assert.equal(
    shouldKeepLocalPermission({ sent: false, createdAt: Date.now() - 120000 }, Date.now()),
    true,
  );
});

test("una tarjeta enviada se conserva durante la ventana inicial", () => {
  const now = Date.now();
  assert.equal(shouldKeepLocalPermission({ sent: true, createdAt: now - 500 }, now), true);
});

test("una tarjeta enviada y antigua puede retirarse", () => {
  const now = Date.now();
  assert.equal(
    shouldKeepLocalPermission({ sent: true, createdAt: now - 5000 }, now),
    false,
  );
});
