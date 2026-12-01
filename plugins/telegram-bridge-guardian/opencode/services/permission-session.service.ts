/*
 * Resolución del directorio real de una sesión para permisos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El directorio se usa como cwd de análisis. Debe ser absoluto, existir y
 * quedar dentro de la ubicación declarada por OpenCode; si no se puede
 * verificar, se devuelve vacío y el análisis usa el workspace.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { CONFIG } from "../../shared/config";
import { asObject, firstString } from "../../shared/text";
import { withTimeout } from "../../shared/time";
import type { PluginServices } from "../../kernel/plugin-services";

export function createPermissionSessionResolver(services: PluginServices) {
  return async function resolveSessionRoot(sessionID: string): Promise<string> {
    if (!sessionID || typeof services.ctx?.session?.get !== "function") return "";
    try {
      const info = asObject(
        await withTimeout(
          services.ctx.session.get({ sessionID }),
          CONFIG.PERMISSION_TIMEOUT_MS,
          "session.get",
        ),
      );
      const locationDirectory = firstString(
        info?.location?.directory,
        info?.data?.location?.directory,
      );
      if (!locationDirectory || !path.isAbsolute(locationDirectory)) return "";

      const baseReal = fs.realpathSync(locationDirectory);
      const subpath = firstString(info?.subpath, info?.data?.subpath);
      const candidate = subpath ? path.resolve(baseReal, subpath) : baseReal;
      const sessionReal = fs.realpathSync(candidate);
      const relative = path.relative(baseReal, sessionReal);
      const insideLocation =
        relative === "" ||
        (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
      if (!insideLocation || !fs.statSync(sessionReal).isDirectory()) return "";
      return sessionReal;
    } catch (error) {
      services.logger.error(
        `[telegram-notify] No se pudo resolver la ubicación de la sesión ${sessionID}:`,
        error,
      );
      return "";
    }
  };
}
