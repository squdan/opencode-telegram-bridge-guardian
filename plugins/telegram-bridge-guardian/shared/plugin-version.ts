/*
 * Versión efectiva del plugin.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La copia manual del directorio incluye `VERSION`, así que no hace falta
 * ejecutar ningún comando de instalación. En el repositorio se cae a
 * `package.json`; si ninguna fuente existe, se devuelve `unknown` para que el
 * informe no quede con un campo vacío. Este módulo no importa el kernel para
 * que los tests puedan comprobarlo sin cargar adaptadores de runtime.
 */
import * as fs from "node:fs";

function readFirstLine(url: URL): string {
  try {
    return fs
      .readFileSync(url, "utf8")
      .split(/\r?\n/)[0]
      ?.trim() || "";
  } catch {
    return "";
  }
}

export function resolvePluginVersion(): string {
  const fromFile = readFirstLine(new URL("../VERSION", import.meta.url));
  if (fromFile) return fromFile;
  try {
    const parsed = JSON.parse(
      fs.readFileSync(new URL("../../../package.json", import.meta.url), "utf8"),
    ) as { version?: unknown };
    if (typeof parsed.version === "string" && parsed.version.trim()) {
      return parsed.version.trim();
    }
  } catch {
    // Sin package.json accesible: se usa el valor de reserva.
  }
  return "unknown";
}
