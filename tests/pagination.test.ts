/*
 * Pruebas del componente de paginación de teclados.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPagination,
  clampPageOffset,
} from "../plugins/telegram-bridge-guardian/telegram/presentation/pagination.ts";

function page(total: number, offset: number, pageSize = 9) {
  const start = Math.min(offset, Math.max(0, total - 1));
  const items = Array.from(
    { length: Math.max(0, Math.min(pageSize, total - start)) },
    (_, index) => start + index,
  );
  return buildPagination({
    items,
    total,
    offset,
    pageSize,
    columns: 5,
    labels: { previous: "Prev", next: "Next" },
    itemButton: (item, globalIndex) => ({
      text: String(globalIndex + 1),
      callback_data: `item:${item}`,
    }),
    previousButton: (nextOffset) => ({
      text: "Prev",
      callback_data: `page:${nextOffset}`,
    }),
    nextButton: (nextOffset) => ({
      text: "Next",
      callback_data: `page:${nextOffset}`,
    }),
  });
}

test("la primera página muestra los elementos y Siguiente", () => {
  const result = page(21, 0);
  assert.equal(result.visibleStart, 1);
  assert.equal(result.visibleEnd, 9);
  assert.equal(result.previousOffset, null);
  assert.equal(result.nextOffset, 9);
  const texts = result.rows.flat().map((button) => button.text);
  assert.deepEqual(texts, ["1", "2", "3", "4", "5", "6", "7", "8", "9", "Next"]);
});

test("la página intermedia muestra Anterior, elementos y Siguiente", () => {
  const result = page(21, 9);
  assert.equal(result.visibleStart, 10);
  assert.equal(result.visibleEnd, 18);
  assert.equal(result.previousOffset, 0);
  assert.equal(result.nextOffset, 18);
  const texts = result.rows.flat().map((button) => button.text);
  assert.deepEqual(texts, [
    "10", "11", "12", "13", "14", "15", "16", "17", "18", "Prev", "Next",
  ]);
});

test("la última página muestra Anterior y los elementos restantes", () => {
  const result = page(21, 18);
  assert.equal(result.visibleStart, 19);
  assert.equal(result.visibleEnd, 21);
  assert.equal(result.previousOffset, 9);
  assert.equal(result.nextOffset, null);
  const texts = result.rows.flat().map((button) => button.text);
  assert.deepEqual(texts, ["19", "20", "21", "Prev"]);
});

test("con menos elementos que una página no hay navegación", () => {
  const result = page(4, 0);
  assert.equal(result.previousOffset, null);
  assert.equal(result.nextOffset, null);
  assert.deepEqual(
    result.rows.flat().map((button) => button.text),
    ["1", "2", "3", "4"],
  );
});

test("el offset se recorta y no se pierden elementos", () => {
  assert.equal(clampPageOffset(-5, 10), 0);
  assert.equal(clampPageOffset(999, 10), 9);
  assert.equal(clampPageOffset(5, 0), 0);
  const result = page(21, 999);
  assert.equal(result.offset, 18);
  assert.equal(result.visibleStart, 19);
  assert.equal(result.visibleEnd, 21);
});

test("un offset intermedio se ajusta al inicio de su página", () => {
  const result = page(21, 1);
  assert.equal(result.offset, 0);
  assert.equal(result.visibleStart, 1);
  assert.equal(result.visibleEnd, 9);
  assert.equal(clampPageOffset(10, 21, 9), 9);
  assert.equal(clampPageOffset(999, 21, 9), 18);
});

test("inline coloca Anterior y Siguiente en los extremos", () => {
  const result = buildPagination({
    items: [9, 10, 11, 12, 13, 14, 15, 16, 17],
    total: 21,
    offset: 9,
    pageSize: 9,
    columns: 5,
    navPlacement: "inline",
    labels: { previous: "Prev", next: "Next" },
    itemButton: (item) => ({ text: String(item), callback_data: `i:${item}` }),
    previousButton: () => ({ text: "Prev", callback_data: "p" }),
    nextButton: () => ({ text: "Next", callback_data: "n" }),
  });
  const texts = result.rows.flat().map((button) => button.text);
  assert.equal(texts[0], "Prev");
  assert.equal(texts.at(-1), "Next");
});
