/*
 * Pruebas de detección de capacidades del runtime.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  capabilitySnapshot,
  hasCapability,
} from "../plugins/telegram-bridge-guardian/opencode/capabilities.ts";

test("detecta las APIs presentes y ausentes", () => {
  const services = {
    ctx: {
      session: { create: () => undefined, prompt: () => undefined },
      permission: { reply: () => undefined },
      storage: { get: () => undefined },
    },
  } as any;

  assert.equal(hasCapability(services, "session.create"), true);
  assert.equal(hasCapability(services, "session.switchAgent"), false);
  assert.equal(hasCapability(services, "permission.reply"), true);
  assert.equal(hasCapability(services, "permission.list"), false);
  assert.equal(hasCapability(services, "storage"), true);

  const snapshot = capabilitySnapshot(services);
  assert.equal(snapshot["session.prompt"], true);
  assert.equal(snapshot["session.interrupt"], false);
});

test("un ctx incompleto no lanza excepciones", () => {
  assert.equal(hasCapability({ ctx: null } as any, "session.create"), false);
  assert.equal(hasCapability({ ctx: {} } as any, "permission.reply"), false);
});
