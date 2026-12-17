/*
 * Enlaces relativos de la documentación.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Un enlace roto en la guía de instalación o de soporte es una trampa para el
 * operador. El test ignora URLs externas y comprueba solo destinos locales.
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

const ROOT = path.resolve(".");
const ROOT_FILES = [
  "README.md",
  "ARCHITECTURE.md",
  "SECURITY.md",
  "SUPPORT.md",
  "PRIVACY.md",
  "CONTRIBUTING.md",
  "CODE_OF_CONDUCT.md",
  "CHANGELOG.md",
  "THIRD-PARTY-NOTICES.md",
  "AGENTS.md",
  "AGENTS.local.example.md",
];

function markdownFiles(directory: string): string[] {
  const result: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      result.push(...markdownFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      result.push(full);
    }
  }
  return result;
}

function linksOf(file: string): string[] {
  const text = fs.readFileSync(file, "utf8");
  const links: string[] = [];
  for (const match of text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const target = match[1];
    if (!target) continue;
    if (target.startsWith("#")) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    links.push(target);
  }
  return links;
}

test("los enlaces relativos de la documentación resuelven", () => {
  const files = [
    ...ROOT_FILES.map((file) => path.join(ROOT, file)),
    ...markdownFiles(path.join(ROOT, "docs")),
    ...markdownFiles(path.join(ROOT, "AGENTS")),
    ...markdownFiles(path.join(ROOT, ".opencode/skills")),
  ];
  const broken: string[] = [];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    for (const target of linksOf(file)) {
      const clean = target.split("#")[0]?.split("?")[0] ?? "";
      if (!clean) continue;
      const resolved = path.resolve(path.dirname(file), clean);
      if (!fs.existsSync(resolved)) {
        broken.push(`${path.relative(ROOT, file)} -> ${target}`);
      }
    }
  }
  assert.deepEqual(broken, [], "enlaces relativos rotos");
});
