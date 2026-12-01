/*
 * Saneamiento de texto para interfaz de usuario.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Los comandos, rutas y títulos provienen del modelo o de contenido leído por
 * el agente. Un atacante puede usar caracteres de control, bidi o de ancho cero
 * para que una tarjeta de permiso se vea distinta de lo que realmente se va a
 * ejecutar (Trojan Source). Todo texto que se muestra para una decisión humana
 * pasa por aquí antes de redactarse.
 */

const DANGEROUS_CONTROLS =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

function describeControl(char: string): string {
  const code = char.codePointAt(0) || 0;
  return `⟦U+${code.toString(16).toUpperCase().padStart(4, "0")}⟧`;
}

/**
 * Sustituye controles peligrosos por un marcador visible. Conserva \n, \r y \t
 * porque son separadores legítimos de texto.
 */
export function sanitizeDisplayText(value: string): string {
  if (!value) return "";
  // CR puede reescribir visualmente una línea en algunos clientes. Se
  // normaliza a LF, que es el separador esperado.
  const normalized = value.replace(/\r\n?/g, "\n");
  return normalized.replace(DANGEROUS_CONTROLS, (char) => describeControl(char));
}

/** Solo comprueba si el texto contiene caracteres que podrían ocultar contenido. */
export function hasDangerousControls(value: string): boolean {
  DANGEROUS_CONTROLS.lastIndex = 0;
  return DANGEROUS_CONTROLS.test(value);
}
