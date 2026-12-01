/*
 * Herramientas de compatibilidad entre sistemas operativos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * `wsl`, `wine`, `cygpath` y `wslpath` no son comandos de una aplicación: son
 * puentes entre plataformas. Se aíslan aquí para que no se confundan con
 * comandos nativos de Linux, Windows o Cygwin.
 */
import type { CommandSpec } from "../../registry/types";
import {
  CYGWIN_PLATFORMS,
  WINDOWS_PLATFORMS,
  WSL_PLATFORMS,
} from "../../paths/platform-groups";
import { nonOptionWords } from "../util";

const WINE_PLATFORMS = ["linux", "darwin", "freebsd", "openbsd", "netbsd"];

const wslSpec: CommandSpec = {
  id: "wsl",
  summary: "Ejecuta un comando en WSL",
  platforms: WINDOWS_PLATFORMS,
  baseCapabilities: ["proc.exec"],
  handler: (ctx) => {
    const words = nonOptionWords(ctx.args);
    if (words.length) {
      ctx.analyzePlatform("wsl", words.map((word) => word.text).join(" "));
    }
  },
};

const wineSpec: CommandSpec = {
  id: "wine",
  summary: "Ejecuta binarios de Windows",
  aliases: ["wine64"],
  platforms: WINE_PLATFORMS,
  baseCapabilities: ["proc.exec"],
  delegate: { mode: "argv", skipOptions: true, platform: "win32" },
};

const cygpathSpec: CommandSpec = {
  id: "cygpath",
  summary: "Traduce rutas Cygwin/Windows",
  platforms: CYGWIN_PLATFORMS,
  baseCapabilities: ["system.info"],
  handler: () => undefined,
};

const wslpathSpec: CommandSpec = {
  id: "wslpath",
  summary: "Traduce rutas WSL/Windows",
  platforms: WSL_PLATFORMS,
  baseCapabilities: ["system.info"],
  handler: () => undefined,
};

export const pathToolSpecs: CommandSpec[] = [
  wslSpec,
  wineSpec,
  cygpathSpec,
  wslpathSpec,
];
