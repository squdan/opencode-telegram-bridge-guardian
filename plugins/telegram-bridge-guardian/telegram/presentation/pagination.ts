/*
 * Componente de paginación para teclados de tarjetas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Es puro: recibe los elementos de la página actual y el estado (offset,
 * total, tamaño) y devuelve filas de botones. El offset viaja en el
 * callback_data; no se guarda estado de navegación en el servidor.
 */

export type PaginationButton = {
  text: string;
  callback_data: string;
};

export type PaginationLabels = {
  previous: string;
  next: string;
};

export type PaginationOptions<T> = {
  /** Elementos de la página actual, ya recortados por el llamador. */
  items: readonly T[];
  /** Total de elementos de la colección. */
  total: number;
  /** Índice global del primer elemento de `items`. */
  offset: number;
  /** Elementos visibles por página. */
  pageSize: number;
  /** Avance entre páginas; por defecto `pageSize`. */
  step?: number;
  /** Botones por fila. */
  columns?: number;
  /**
   * `separate` deja una fila propia para Anterior/Siguiente. `inline` los
   * coloca en la misma secuencia de elementos.
   */
  navPlacement?: "separate" | "inline";
  labels: PaginationLabels;
  itemButton: (item: T, globalIndex: number) => PaginationButton | null;
  previousButton: (offset: number) => PaginationButton | null;
  nextButton: (offset: number) => PaginationButton | null;
};

export type PaginationResult = {
  rows: PaginationButton[][];
  page: number;
  pages: number;
  offset: number;
  visibleStart: number;
  visibleEnd: number;
  previousOffset: number | null;
  nextOffset: number | null;
};

export function clampPageOffset(
  offset: number,
  total: number,
  step = 1,
): number {
  const safeTotal = Math.max(0, Math.floor(total));
  if (safeTotal === 0) return 0;
  const safeStep = Math.max(1, Math.floor(step));
  const maxStart = Math.floor((safeTotal - 1) / safeStep) * safeStep;
  const safeOffset = Math.max(0, Math.floor(offset));
  return Math.min(Math.floor(safeOffset / safeStep) * safeStep, maxStart);
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    rows.push(items.slice(index, index + size));
  }
  return rows;
}

export function buildPagination<T>(
  options: PaginationOptions<T>,
): PaginationResult {
  const total = Math.max(0, Math.floor(options.total));
  const pageSize = Math.max(1, Math.floor(options.pageSize));
  const step = Math.max(1, Math.floor(options.step ?? pageSize));
  const columns = Math.max(1, Math.floor(options.columns ?? 5));
  const offset = clampPageOffset(options.offset, total, step);
  const visibleEnd = Math.min(offset + pageSize, total);
  const hasPrevious = offset > 0;
  const hasNext = offset + pageSize < total;
  const previousOffset = hasPrevious ? Math.max(0, offset - step) : null;
  const nextOffset = hasNext ? Math.min(total - 1, offset + step) : null;

  const itemButtons = options.items
    .map((item, index) => options.itemButton(item, offset + index))
    .filter((button): button is PaginationButton => button !== null);
  const previous =
    hasPrevious && previousOffset !== null
      ? options.previousButton(previousOffset)
      : null;
  const next =
    hasNext && nextOffset !== null ? options.nextButton(nextOffset) : null;

  let rows: PaginationButton[][];
  if (options.navPlacement === "inline") {
    rows = chunk(
      [...(previous ? [previous] : []), ...itemButtons, ...(next ? [next] : [])],
      columns,
    );
  } else {
    rows = chunk(itemButtons, columns);
    const navigation = [previous, next].filter(
      (button): button is PaginationButton => button !== null,
    );
    if (navigation.length) rows.push(navigation);
  }

  return {
    rows,
    page: Math.floor(offset / step) + 1,
    pages: Math.max(1, Math.ceil(total / step)),
    offset,
    visibleStart: total === 0 ? 0 : offset + 1,
    visibleEnd,
    previousOffset,
    nextOffset,
  };
}
