/*
 * Utilidades asíncronas compartidas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Ejecuta `fn` sobre cada elemento con un límite de concurrencia. Se usa para
 * recorrer el árbol de sesiones sin lanzar decenas de llamadas simultáneas al
 * runtime ni serializarlas todas.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  if (items.length === 0) return results;
  const concurrency = Math.max(1, Math.min(Math.floor(limit), items.length));
  let nextIndex = 0;

  const workers = Array.from({ length: concurrency }, async () => {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index]!, index);
    }
  });

  await Promise.all(workers);
  return results;
}
