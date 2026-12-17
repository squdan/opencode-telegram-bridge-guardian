/*
 * Estructura de reglas para agentes, skills y documentación.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Las reglas viven en AGENTS/ y los procedimientos en .opencode/skills/.
 * Este test evita que una skill quede huérfana o que se dupliquen reglas en
 * lugares prohibidos.
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

const ROOT = path.resolve(".");

function markdownFiles(directory: string): string[] {
  const result: string[] = [];
  if (!fs.existsSync(directory)) return result;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...markdownFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".md")) result.push(full);
  }
  return result;
}

function linkTargets(text: string): string[] {
  const targets: string[] = [];
  for (const match of text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const target = match[1];
    if (!target || target.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    targets.push(target.split("#")[0] ?? "");
  }
  return targets.filter(Boolean);
}

test("AGENTS.md enlaza todos los dueños de AGENTS/ y todas las skills", () => {
  const index = fs.readFileSync(path.join(ROOT, "AGENTS.md"), "utf8");
  const targets = linkTargets(index);
  const owners = fs
    .readdirSync(path.join(ROOT, "AGENTS"))
    .filter((name) => name.endsWith(".md"))
    .map((name) => `AGENTS/${name}`);
  for (const owner of owners) {
    assert.ok(targets.includes(owner), `falta en AGENTS.md: ${owner}`);
  }

  const skillsDir = path.join(ROOT, ".opencode/skills");
  const skills = fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `.opencode/skills/${entry.name}/SKILL.md`)
    .sort();
  for (const skill of skills) {
    assert.ok(targets.includes(skill), `falta en AGENTS.md: ${skill}`);
  }
  for (const target of targets.filter((item) => item.startsWith(".opencode/skills/"))) {
    assert.ok(skills.includes(target), `skill enlazada inexistente: ${target}`);
  }
});

test("cada skill tiene frontmatter, procedimiento y reglas", () => {
  for (const file of markdownFiles(path.join(ROOT, ".opencode/skills"))) {
    const text = fs.readFileSync(file, "utf8");
    const relative = path.relative(ROOT, file);
    assert.match(text, /^---\r?\nname: .+\r?\ndescription: .+\r?\n---\r?\n/, relative);
    assert.match(text, /^## Procedimiento$/m, `${relative}: falta ## Procedimiento`);
    assert.match(text, /^## Reglas$/m, `${relative}: falta ## Reglas`);
  }
});

test("las guías how-to orientan y enlazan a la skill canónica", () => {
  for (const file of markdownFiles(path.join(ROOT, "docs/how-to"))) {
    const text = fs.readFileSync(file, "utf8");
    const relative = path.relative(ROOT, file);
    assert.ok(text.includes(".opencode/skills/"), `${relative}: no enlaza a una skill`);
    assert.ok(text.trim().split(/\r?\n/).length >= 5, `${relative}: guía demasiado vacía`);
    assert.ok(text.length > 250, `${relative}: falta contexto de la tarea`);
  }
});

test("docs/index.md mantiene los documentos canónicos y release", () => {
  const index = fs.readFileSync(path.join(ROOT, "docs/index.md"), "utf8");
  for (const doc of [
    "architecture.md",
    "command-analysis.md",
    "diagnostics.md",
    "environment.md",
    "invariants.md",
    "release.md",
    "repository.md",
    "testing.md",
    "start/instalacion-telegram.md",
    "reference/capabilities.md",
  ]) {
    assert.ok(index.includes(`(${doc})`) || index.includes(`(docs/${doc})`), `falta en docs/index.md: ${doc}`);
  }
});

test("no hay AGENTS.md dentro del código del plugin", () => {
  const found = markdownFiles(path.join(ROOT, "plugins")).filter(
    (file) => path.basename(file).toLowerCase() === "agents.md",
  );
  assert.deepEqual(found, []);
});
