/*
 * Pruebas del menú de comandos de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  MENU_COMMANDS,
  commandsFor,
  publishCommandMenu,
} from "../plugins/telegram-bridge-guardian/telegram/services/command-menu.service.ts";
import { createTelegramCommandHandlers } from "../plugins/telegram-bridge-guardian/telegram/commands/index.ts";
import { TelegramCommandRegistry } from "../plugins/telegram-bridge-guardian/telegram/command-registry.ts";

test("el menú incluye todos los comandos principales, también help y config", () => {
  const names = MENU_COMMANDS.map((item) => item.command);
  for (const expected of [
    "help",
    "config",
    "new",
    "sessions",
    "use",
    "prompt",
    "mode",
    "interrupt",
    "pending",
    "approve",
    "always",
    "reject",
    "autoaprobar",
    "audit",
    "language",
  ]) {
    assert.ok(names.includes(expected), `falta ${expected}`);
  }
  assert.equal(new Set(names).size, names.length);
});

test("las descripciones del menú están presentes y caben en Telegram", () => {
  for (const locale of ["es", "en"] as const) {
    const commands = commandsFor(locale);
    assert.equal(commands.length, MENU_COMMANDS.length);
    for (const item of commands) {
      assert.ok(item.description.trim().length > 0);
      assert.ok(item.description.length <= 256);
    }
  }
});

test("publishCommandMenu publica las listas y fuerza el botón de comandos", async () => {
  const calls: Array<{ method: string; args: any[] }> = [];
  const services: any = {
    logger: { debug: () => undefined, warn: () => undefined },
    telegramClient: {
      setMyCommands: async (...args: any[]) => {
        calls.push({ method: "setMyCommands", args });
        return true;
      },
      setChatMenuButton: async (...args: any[]) => {
        calls.push({ method: "setChatMenuButton", args });
        return true;
      },
    },
  };
  await publishCommandMenu(services);
  assert.equal(calls.filter((call) => call.method === "setMyCommands").length, 3);
  const button = calls.find((call) => call.method === "setChatMenuButton");
  assert.deepEqual(button?.args[0], { type: "commands" });
});

test("todo comando del menú resuelve a un handler registrado", () => {
  const registry = new TelegramCommandRegistry(createTelegramCommandHandlers());
  const missing = MENU_COMMANDS.map((item) => item.command).filter(
    (command) => !registry.find(`/${command}`),
  );
  assert.deepEqual(missing, [], "comandos del menú sin handler");
});
