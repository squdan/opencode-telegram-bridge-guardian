/*
 * Pruebas de patrones «Siempre»: los comodines amplios no habilitan la regla.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { formatPermissionSavePatterns } from "../plugins/telegram-bridge-guardian/opencode/formatting/permission-patterns.ts";
import { setLocale } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";

setLocale("es", true);

test("los patrones demasiado amplios no habilitan «Siempre»", () => {
  for (const pattern of ["*", "**", "*:*", "bash:*", "read:*", "src/**", "bash:cat *"]) {
    const formatted = formatPermissionSavePatterns([pattern]);
    assert.equal(formatted.safeForAlways, false, pattern);
    assert.equal(formatted.hasExplicitPatterns, true, pattern);
    assert.match(formatted.text, /demasiado amplio|patrón/i);
  }
});

test("los patrones concretos sí habilitan «Siempre»", () => {
  for (const pattern of ["bash:cat README.md", "read:src/index.ts", "git status"]) {
    const formatted = formatPermissionSavePatterns([pattern]);
    assert.equal(formatted.safeForAlways, true, pattern);
  }
});

test("una lista mixta con un patrón amplio bloquea el conjunto", () => {
  const formatted = formatPermissionSavePatterns(["bash:cat README.md", "bash:*"]);
  assert.equal(formatted.safeForAlways, false);
  assert.match(formatted.text, /demasiado amplio/i);
});

test("los patrones amplios se citan exactamente y no se confunden con el comando", () => {
  const formatted = formatPermissionSavePatterns([
    "npm run check *",
    "npm test *",
    "tail *",
  ]);
  assert.equal(formatted.safeForAlways, false);
  assert.deepEqual(formatted.broadPatterns, ["npm run check *", "npm test *", "tail *"]);
  assert.match(formatted.text, /OpenCode propone patrones demasiado amplios/);
  assert.match(formatted.text, /`npm run check \*`/);
  assert.match(formatted.text, /`npm test \*`/);
  assert.match(formatted.text, /`tail \*`/);
  assert.doesNotMatch(formatted.text, /no ha propuesto/i);
  assert.match(formatted.unavailableReason, /demasiado amplios/);
});

test("los patrones usables se presentan como lo que se guardará", () => {
  const formatted = formatPermissionSavePatterns(["bash:cat README.md"]);
  assert.equal(formatted.safeForAlways, true);
  assert.match(formatted.text, /se guardarán si eliges «Siempre»/);
  assert.doesNotMatch(formatted.text, /no disponible/);
});
