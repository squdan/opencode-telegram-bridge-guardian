/*
 * División de texto para los límites de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Telegram limita el texto en unidades UTF-16 (`.length` de JavaScript), no en
 * code points. Un emoji puede ocupar dos unidades, así que se acumulan unidades
 * y se corta siempre entre code points completos para no romper pares
 * sustitutos.
 */
export function splitTelegramText(input: string, maxLength: number): string[] {
  const text = input || " ";
  const limit = Math.max(2, Math.floor(maxLength));
  const chars = Array.from(text);
  const chunks: string[] = [];
  let offset = 0;

  while (offset < chars.length) {
    let end = offset;
    let units = 0;
    while (end < chars.length) {
      const size = chars[end]!.length;
      if (units + size > limit) break;
      units += size;
      end += 1;
    }
    // Un code point aislado nunca debería superar el límite, pero si el llamador
    // pasa un límite mínimo se garantiza al menos un avance.
    if (end === offset) end = offset + 1;

    if (end < chars.length) {
      let splitAt = -1;
      const minBreak = offset + Math.floor((end - offset) * 0.65);
      for (let i = end; i > minBreak; i--) {
        const ch = chars[i - 1];
        if (ch === "\n" || ch === " ") {
          splitAt = i;
          break;
        }
      }
      if (splitAt > offset) end = splitAt;
    }

    const chunk = chars.slice(offset, end).join("");
    if (chunk) chunks.push(chunk);
    offset = end;
  }

  return chunks.length ? chunks : [" "];
}
