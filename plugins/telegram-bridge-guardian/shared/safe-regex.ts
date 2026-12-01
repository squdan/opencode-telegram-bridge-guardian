/*
 * Compilación defensiva de expresiones regulares externas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Los formularios de OpenCode pueden aportar un `pattern` controlado por el
 * agente. Compilarlo y ejecutarlo contra el texto de Telegram sin límites
 * permite ReDoS y bloquea el bucle que también atiende permisos y polling.
 */

const MAX_PATTERN_LENGTH = 200;
const MAX_TESTED_TEXT_LENGTH = 4096;

/**
 * Heurística conservadora: rechaza patrones largos, cuantificadores anidados,
 * alternancias cuantificadas, retro-referencias y concatenaciones de comodines
 * que son la base habitual de una explosión combinatoria.
 */
export function isSafeRegexPattern(pattern: unknown): boolean {
  if (typeof pattern !== "string") return false;
  const value = pattern.trim();
  if (!value || value.length > MAX_PATTERN_LENGTH) return false;
  if (/\\(?:[1-9]|k<)/.test(value)) return false;
  // Lookarounds son una fuente habitual de backtracking catastrófico y no son
  // necesarios para la validación simple de formularios.
  if (/\(\?(?:=|!|<=|<!)/.test(value)) return false;
  if (/(?:^|[^\\])\((?:[^()\\]|\\.)*[+*{](?:[^()\\]|\\.)*\)\s*[+*{]/.test(value)) return false;
  if (/(?:\.\*|\.\+)[\s\S]{0,40}(?:\.\*|\.\+)/.test(value)) return false;
  if (/\((?:[^()\\]|\\.)*\|(?:[^()\\]|\\.)*\)\s*[+*{]/.test(value) && value.length > 60)
    return false;
  return true;
}

/**
 * Devuelve true/false si el patrón es seguro y se pudo evaluar; null si el
 * patrón no es fiable y debe rechazarse el valor (fail-closed).
 */
export function testSafeRegex(pattern: string, value: string): boolean | null {
  if (!isSafeRegexPattern(pattern)) return null;
  if (typeof value !== "string" || value.length > MAX_TESTED_TEXT_LENGTH) return null;
  try {
    return new RegExp(pattern).test(value);
  } catch {
    return null;
  }
}
