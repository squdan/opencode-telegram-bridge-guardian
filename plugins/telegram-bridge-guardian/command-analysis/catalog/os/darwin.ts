/*
 * Comandos nativos de macOS.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Todas las entradas declaran `platforms: darwin`. Lo que no se interpreta se
 * degrada a `unknown`; ninguna variante se aplica por accidente en Linux.
 */
import type { CommandSpec } from "../../registry/types";
import { DARWIN_PLATFORMS } from "../../paths/platform-groups";
import { nonOptionWords } from "../util";
import {
  clipboardRead,
  clipboardWrite,
  first,
  info,
  packageManager,
  serviceControl,
} from "../core/factories";

const DARWIN = DARWIN_PLATFORMS;

const macOpen: CommandSpec = {
  id: "open",
  summary: "Abre un archivo, aplicación o URL (macOS)",
  platforms: DARWIN,
  baseCapabilities: ["proc.exec"],
  handler: (ctx) => {
    for (const word of nonOptionWords(ctx.args)) {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(word.text)) {
        ctx.add("net.outbound", "medio", "abre una URL");
      } else if (!word.text.startsWith("-")) {
        ctx.inspectPath(word.text, "read", "abre un archivo o aplicación");
      }
    }
  },
};

const macSecurity: CommandSpec = {
  id: "security",
  summary: "Accede al llavero y certificados (macOS)",
  platforms: DARWIN,
  baseCapabilities: ["secrets.read", "system.config"],
  baseRisk: "crítico",
  handler: (ctx) => {
    ctx.add("secrets.read", "crítico", "consulta o modifica el llavero de macOS");
  },
};

const macDisk: CommandSpec = {
  id: "diskutil",
  summary: "Gestiona discos y volúmenes (macOS)",
  platforms: DARWIN,
  handler: (ctx) => {
    const sub = first(ctx);
    if (["list", "info", "activity"].includes(sub) || !sub) {
      ctx.add("system.info", "bajo", "consulta discos y volúmenes");
      return;
    }
    ctx.add("disk.destroy", "crítico", `modifica o borra discos (diskutil ${sub})`);
    ctx.add("system.config", "alto", "modifica la configuración de discos");
  },
};

const macDefaults: CommandSpec = {
  id: "defaults",
  summary: "Lee o escribe preferencias (macOS)",
  platforms: DARWIN,
  handler: (ctx) => {
    const sub = first(ctx);
    if (["read", "read-type", "domains", "find", "export"].includes(sub)) {
      ctx.add("system.info", "bajo", `consulta preferencias (defaults ${sub})`);
      return;
    }
    ctx.add("system.config", "alto", `modifica preferencias (defaults ${sub || "write"})`);
  },
};

const macPmset: CommandSpec = {
  id: "pmset",
  summary: "Gestiona energía y suspensión (macOS)",
  platforms: DARWIN,
  handler: (ctx) => {
    const sub = first(ctx);
    if (sub === "-g" || sub === "displaysleep" || sub === "sleep") {
      ctx.add("system.info", "bajo", "consulta la configuración de energía");
      return;
    }
    ctx.add("system.power", "crítico", "cambia el estado de energía del sistema");
    ctx.add("system.config", "alto", "modifica la configuración de energía");
  },
};

const macSoftwareUpdate: CommandSpec = {
  id: "softwareupdate",
  summary: "Actualiza el sistema (macOS)",
  platforms: DARWIN,
  handler: (ctx) => {
    const hasInstall = ctx.args.some((word) => ["-i", "--install"].includes(word.text));
    if (!hasInstall) {
      ctx.add("system.info", "bajo", "consulta actualizaciones disponibles");
      return;
    }
    ctx.add("pkg.install", "alto", "instala actualizaciones del sistema");
    ctx.add("system.config", "alto", "modifica el software del sistema");
  },
};

const macNetwork: CommandSpec = {
  id: "networksetup",
  summary: "Configura la red (macOS)",
  platforms: DARWIN,
  handler: (ctx) => {
    const sub = first(ctx);
    if (sub.startsWith("-get") || sub === "-listallnetworkservices") {
      ctx.add("system.info", "bajo", "consulta la configuración de red");
      return;
    }
    ctx.add("system.config", "alto", "modifica la configuración de red");
    ctx.add("net.listen", "medio", "cambia servicios de red");
  },
};

const macTmutil: CommandSpec = {
  id: "tmutil",
  summary: "Gestiona Time Machine (macOS)",
  platforms: DARWIN,
  handler: (ctx) => {
    const sub = first(ctx);
    if (["listbackups", "destinationinfo", "status", "latestbackup"].includes(sub)) {
      ctx.add("system.info", "bajo", "consulta copias de Time Machine");
      return;
    }
    ctx.add("system.config", "alto", "modifica copias de seguridad del sistema");
    ctx.add("fs.write", "alto", "modifica copias de seguridad");
  },
};

export const darwinCommands: CommandSpec[] = [
  macOpen,
  macSecurity,
  macDisk,
  macDefaults,
  macPmset,
  macSoftwareUpdate,
  macNetwork,
  macTmutil,
  info("sw-vers", "Versión de macOS", DARWIN, ["sw_vers"], "system.info"),
  clipboardWrite("pbcopy", "Escribe el portapapeles (macOS)", DARWIN),
  clipboardRead("pbpaste", "Lee el portapapeles (macOS)", DARWIN),
  packageManager("port", "MacPorts", DARWIN, ["portindex"]),
  serviceControl("launchctl", "Control de servicios (macOS)", DARWIN),
];
