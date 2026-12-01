/*
 * Información del sistema, gestores de paquetes y portapapeles portables.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Solo entran comandos que existen en varias plataformas o que declaran sus
 * plataformas explícitamente. Lo específico de macOS, BSD, Android o Windows
 * vive en su módulo de sistema operativo.
 */
import type { CommandSpec } from "../../registry/types";
import { LINUX_PLATFORMS, POSIX_NATIVE_PLATFORMS } from "../../paths/platform-groups";
import { clipboardRead, clipboardWrite, info, packageManager } from "./factories";

const LINUX = LINUX_PLATFORMS;
const POSIX = POSIX_NATIVE_PLATFORMS;

export const coreInfoSpecs: CommandSpec[] = [
  {
    id: "printenv",
    summary: "Imprime variables de entorno",
    aliases: ["set"],
    baseCapabilities: ["env.read"],
    handler: (ctx) => {
      if (ctx.base === "set" && ctx.args.some((word) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(word.text))) {
        ctx.add("env.write", "bajo", "define variables del shell");
      }
    },
  },
  info("free", "Memoria libre", LINUX, ["vmstat"], "system.info"),
  info("uptime", "Tiempo encendido", POSIX, undefined, "system.info"),
  info("lscpu", "Información de CPU", LINUX, ["lsblk", "lspci", "lsusb"], "system.info"),
  info("pgrep", "Busca procesos por nombre", POSIX, ["pgrep"], "proc.read"),
  info("lsof", "Lista archivos abiertos", POSIX, ["fuser"], "proc.read"),
  info("top", "Monitoriza procesos", POSIX, ["htop"], "proc.read"),
  info("uname", "Información del sistema", POSIX, undefined, "system.info"),
  info("hostname", "Nombre del host", undefined, undefined, "system.info"),
  packageManager("yay", "AUR helper", LINUX, ["paru"]),
  packageManager("xbps-install", "Gestor de paquetes Void", LINUX, ["xbps-remove", "xbps-query"]),
  packageManager("eopkg", "Gestor de paquetes Solus", LINUX, ["swupd"]),
  clipboardRead("xclip", "Portapapeles X11", LINUX, ["xsel"]),
  clipboardRead("wl-paste", "Lee el portapapeles Wayland", LINUX),
  clipboardWrite("wl-copy", "Escribe el portapapeles Wayland", LINUX),
];
