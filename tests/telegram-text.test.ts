/*
 * Pruebas de división de mensajes con límite UTF-16 y emojis.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { splitTelegramText } from "../plugins/telegram-bridge-guardian/telegram/text.ts";

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

test("cada fragmento respeta el límite en unidades UTF-16", () => {
  const input = "😀".repeat(500);
  const chunks = splitTelegramText(input, 200);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 200, `fragmento de ${chunk.length} unidades`);
  }
  assert.equal(chunks.join(""), input);
});

test("no corta pares sustitutos ni pierde contenido", () => {
  const input = "texto 😀😀😀 ".repeat(100);
  const chunks = splitTelegramText(input, 137);
  for (const chunk of chunks) {
    assert.doesNotMatch(chunk, LONE_SURROGATE);
  }
  assert.equal(chunks.join(""), input);
});

test("prefiere cortes en saltos de línea o espacios", () => {
  const input = `${"a".repeat(80)}\n${"b".repeat(80)}`;
  const chunks = splitTelegramText(input, 100);
  assert.equal(chunks.join(""), input);
  assert.ok(chunks[0].endsWith("\n"), "el primer fragmento debería terminar en salto de línea");
});

test("entrada vacía devuelve un fragmento utilizable", () => {
  assert.deepEqual(splitTelegramText("", 100), [" "]);
});
