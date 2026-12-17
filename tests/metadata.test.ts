/*
 * Pruebas de las fuentes únicas de metadatos: capacidades, comandos y eventos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CAPABILITY_DESCRIPTORS,
  type Capability,
} from "../plugins/telegram-bridge-guardian/shared/capabilities.ts";
import { capabilityLabels } from "../plugins/telegram-bridge-guardian/shared/capability-labels.ts";
import {
  CAPABILITY_POLICY,
  capabilitiesForCategories,
  neverAutoApproveCapabilities,
} from "../plugins/telegram-bridge-guardian/opencode/policy/capability-registry.ts";
import { NEVER_AUTO_APPROVE } from "../plugins/telegram-bridge-guardian/opencode/policy/capabilities.ts";
import { COMMAND_DESCRIPTORS } from "../plugins/telegram-bridge-guardian/telegram/commands/manifest.ts";
import { createTelegramCommandHandlers } from "../plugins/telegram-bridge-guardian/telegram/commands/index.ts";
import { TelegramCommandRegistry } from "../plugins/telegram-bridge-guardian/telegram/command-registry.ts";
import { createOpenCodeEventHandlers } from "../plugins/telegram-bridge-guardian/opencode/events/index.ts";
import { isClassifiedEvent } from "../plugins/telegram-bridge-guardian/opencode/events/classification.ts";
import { resolvePluginVersion } from "../plugins/telegram-bridge-guardian/shared/plugin-version.ts";
import { defaultUserAgent } from "../plugins/telegram-bridge-guardian/integrations/opencode-go/config.ts";

const capabilities = Object.keys(CAPABILITY_DESCRIPTORS) as Capability[];

test("toda capacidad tiene política y etiqueta humana", () => {
  for (const capability of capabilities) {
    assert.ok(CAPABILITY_POLICY[capability], `sin política: ${capability}`);
    assert.ok(capabilityLabels([capability]).length > 0, `sin etiqueta: ${capability}`);
  }
});

test("la lista de nunca autoaprobar se deriva de la política", () => {
  const derived = neverAutoApproveCapabilities().sort();
  assert.deepEqual([...NEVER_AUTO_APPROVE].sort(), derived);
  assert.ok(derived.includes("secrets.read"));
  assert.ok(derived.includes("unknown"));
  assert.ok(derived.includes("git.write"));
  assert.ok(!derived.includes("fs.read"));
});

test("las categorías de activación solo incluyen capacidades resumibles", () => {
  const read = capabilitiesForCategories(["read"]);
  assert.deepEqual(read, ["fs.read"]);
  const config = capabilitiesForCategories(["config"]);
  assert.deepEqual(config, ["system.config", "env.read", "env.write"]);
});

test("todo comando del manifiesto resuelve y todo handler tiene entrada", () => {
  const registry = new TelegramCommandRegistry(createTelegramCommandHandlers());
  for (const descriptor of COMMAND_DESCRIPTORS) {
    assert.ok(registry.find(`/${descriptor.command}`), `sin handler: ${descriptor.command}`);
  }
  const manifestNames = new Set(COMMAND_DESCRIPTORS.map((descriptor) => descriptor.command));
  for (const handler of registry.all()) {
    const primary = handler.names[0].replace(/^\//, "");
    assert.ok(manifestNames.has(primary), `handler sin manifiesto: ${primary}`);
  }
});

test("la versión del plugin se resuelve desde package.json en el repositorio", () => {
  assert.match(resolvePluginVersion(), /^\d+\.\d+\.\d+/);
});

test("el User-Agent por defecto usa la versión del plugin", () => {
  assert.equal(defaultUserAgent("1.0.0"), "opencode-telegram-bridge-guardian/1.0.0");
  assert.equal(defaultUserAgent(" unknown "), "opencode-telegram-bridge-guardian/1.0");
});

test("VERSION de la copia manual coincide con package.json", () => {
  const versionFile = readFileSync(
    new URL("../plugins/telegram-bridge-guardian/VERSION", import.meta.url),
    "utf8",
  )
    .split(/\r?\n/)[0]
    ?.trim();
  const pkg = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { version?: unknown };
  assert.match(versionFile || "", /^\d+\.\d+\.\d+/);
  assert.equal(versionFile, pkg.version);
  assert.equal(resolvePluginVersion(), pkg.version);
});

test("todo tipo de evento de un handler está clasificado", () => {
  const handlers = createOpenCodeEventHandlers({} as any);
  const types = handlers.flatMap((handler) => [...handler.types]);
  const unclassified = types.filter((type) => !isClassifiedEvent(type));
  assert.deepEqual(unclassified, [], "eventos sin clasificar");
});
