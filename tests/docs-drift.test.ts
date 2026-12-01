/*
 * Deriva entre la configuración y la documentación.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Una variable nueva sin documentar es una trampa para el operador: no puede
 * saber que existe ni qué valor efectivo tiene.
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

const CONFIG = path.resolve("plugins/telegram-bridge-guardian/shared/config.ts");
const CONFIG_SCHEMA = path.resolve("plugins/telegram-bridge-guardian/shared/config-schema.ts");
const OPENCODE_GO_CONFIG = path.resolve("plugins/telegram-bridge-guardian/integrations/opencode-go/config.ts");
const ENVIRONMENT = path.resolve("docs/environment.md");
const DOCS = [
  "README.md",
  "docs/environment.md",
  "docs/advanced-config.md",
  "docs/compatibility.md",
  "docs/flows.md",
  "telegram.env.example",
];

function documentedVariables(): string[] {
  const source = [CONFIG, CONFIG_SCHEMA, OPENCODE_GO_CONFIG]
    .map((file) => fs.readFileSync(file, "utf8"))
    .join("\n");
  const keys = new Set<string>();
  for (const match of source.matchAll(/"(TELEGRAM_[A-Z0-9_]+|OPENCODE_[A-Z0-9_]+|GUARDIAN_[A-Z0-9_]+)"/g)) {
    keys.add(match[1]);
  }
  return [...keys].sort();
}

test("toda variable leída por la configuración aparece en la documentación", () => {
  const keys = documentedVariables();
  assert.ok(keys.length >= 30, `solo se encontraron ${keys.length} variables`);
  const docs = DOCS.map((file) => fs.readFileSync(path.resolve(file), "utf8")).join("\n");
  const missing = keys.filter((key) => !docs.includes(key));
  assert.deepEqual(missing, [], "variables sin documentar");
});

test("la referencia canónica documenta todas las variables", () => {
  const keys = documentedVariables();
  const environment = fs.readFileSync(ENVIRONMENT, "utf8");
  const missing = keys.filter((key) => !environment.includes(key));
  assert.deepEqual(missing, [], "variables sin documentar en docs/environment.md");
});
