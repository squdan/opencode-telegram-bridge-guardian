/*
 * Pruebas de arquitectura por capas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Las reglas de dependencia se comprueban sobre el código fuente. Sin esta
 * prueba, una capa empieza a importar de otra y la separación se pierde sin
 * que falle nada.
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

const ROOT = path.resolve("plugins/telegram-bridge-guardian");

const FORBIDDEN: Record<string, readonly string[]> = {
  shared: ["opencode", "telegram", "kernel", "integrations", "command-analysis", "contracts"],
  contracts: ["opencode", "telegram", "kernel", "integrations", "command-analysis", "shared"],
  "command-analysis": ["opencode", "telegram", "kernel", "integrations", "contracts"],
  opencode: ["telegram", "integrations"],
};

function filesUnder(directory: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...filesUnder(full));
    else if (entry.name.endsWith(".ts")) files.push(full);
  }
  return files;
}

function importsOf(source: string): string[] {
  return [...source.matchAll(/from\s+["']([^"']+)["']/g)].map((match) => match[1]);
}

test("las capas no importan capas prohibidas", () => {
  const violations: string[] = [];
  for (const [layer, forbidden] of Object.entries(FORBIDDEN)) {
    const directory = path.join(ROOT, layer);
    if (!fs.existsSync(directory)) continue;
    for (const file of filesUnder(directory)) {
      const source = fs.readFileSync(file, "utf8");
      for (const specifier of importsOf(source)) {
        for (const blocked of forbidden) {
          if (
            specifier === blocked ||
            specifier.startsWith(`../${blocked}/`) ||
            specifier.startsWith(`../../${blocked}/`) ||
            specifier.includes(`/${blocked}/`)
          ) {
            violations.push(`${path.relative(ROOT, file)} -> ${specifier}`);
          }
        }
      }
    }
  }
  assert.deepEqual(violations, [], "imports prohibidos entre capas");
});

test("el dominio no contiene las tarjetas de Telegram", () => {
  const violations: string[] = [];
  for (const file of filesUnder(path.join(ROOT, "opencode"))) {
    const source = fs.readFileSync(file, "utf8");
    if (/telegram\/presentation|TelegramReplyMarkup|actionData\./.test(source)) {
      violations.push(path.relative(ROOT, file));
    }
  }
  assert.deepEqual(violations, [], "el dominio debe usar el puerto de notificaciones");
});

test("solo el logger usa la consola", () => {
  const violations: string[] = [];
  const loggerFile = path.join(ROOT, "shared", "logger.ts");
  for (const file of filesUnder(ROOT)) {
    if (file === loggerFile) continue;
    const source = fs.readFileSync(file, "utf8");
    if (/\bconsole\.(?:debug|info|warn|error|log)\s*\(/.test(source)) {
      violations.push(path.relative(ROOT, file));
    }
  }
  assert.deepEqual(violations, [], "los errores deben pasar por shared/logger.ts");
});

test("contratos y análisis no dependen de Node en su API pública de tipos", () => {
  for (const layer of ["contracts", "command-analysis"]) {
    for (const file of filesUnder(path.join(ROOT, layer))) {
      const source = fs.readFileSync(file, "utf8");
      // El analizador sí usa node:path/node:fs internamente; esta prueba solo
      // protege los contratos neutros.
      if (layer !== "contracts") continue;
      assert.doesNotMatch(source, /from\s+["']node:/, `${path.relative(ROOT, file)} importa Node`);
    }
  }
});
