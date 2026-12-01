/*
 * Pruebas del ciclo de vida del kernel.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { PluginKernel } from "../plugins/telegram-bridge-guardian/kernel/plugin-kernel.ts";
import type { PluginComponent } from "../plugins/telegram-bridge-guardian/shared/types.ts";

test("un arranque fallido detiene los componentes ya iniciados", async () => {
  const events: string[] = [];
  const first: PluginComponent = {
    start: async () => {
      events.push("start:first");
    },
    stop: async () => {
      events.push("stop:first");
    },
  };
  const second: PluginComponent = {
    start: async () => {
      events.push("start:second");
      throw new Error("fallo simulado");
    },
    stop: async () => {
      events.push("stop:second");
    },
  };

  const kernel = new PluginKernel([first, second]);
  await assert.rejects(() => kernel.start(), /fallo simulado/);
  assert.deepEqual(events, ["start:first", "start:second", "stop:first"]);
});
