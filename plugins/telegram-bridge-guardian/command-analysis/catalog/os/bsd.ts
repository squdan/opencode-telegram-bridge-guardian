/*
 * Comandos nativos de la familia BSD.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * FreeBSD, OpenBSD, NetBSD y macOS comparten muchos comandos. Los que solo
 * existen en BSD declaran ese grupo y no se aplican en Linux ni Windows.
 */
import type { CommandSpec } from "../../registry/types";
import { BSD_PLATFORMS } from "../../paths/platform-groups";
import { first, info, packageManager, serviceControl } from "../core/factories";

const BSD = BSD_PLATFORMS;

const bsdPackage: CommandSpec = {
  id: "pkg",
  summary: "Gestor de paquetes BSD",
  platforms: BSD,
  handler: (ctx) => {
    const sub = first(ctx);
    if (["info", "search", "list", "query", "which"].includes(sub)) {
      ctx.add("pkg.read", "bajo", `consulta paquetes (pkg ${sub})`);
      return;
    }
    if (["delete", "remove", "autoremove", "clean"].includes(sub)) {
      ctx.add("pkg.remove", "alto", `desinstala paquetes (pkg ${sub})`);
      return;
    }
    ctx.add("pkg.install", "medio", `instala o actualiza paquetes (pkg ${sub || "install"})`);
  },
};

const bsdPf: CommandSpec = {
  id: "pfctl",
  summary: "Cortafuegos PF",
  platforms: BSD,
  handler: (ctx) => {
    if (ctx.args.some((word) => ["-s", "-sr", "-sa"].includes(word.text))) {
      ctx.add("system.info", "bajo", "consulta reglas del cortafuegos");
      return;
    }
    ctx.add("system.config", "alto", "modifica reglas del cortafuegos");
    ctx.add("net.listen", "medio", "modifica reglas de red");
  },
};

const bsdKld: CommandSpec = {
  id: "kldload",
  summary: "Carga módulos del kernel (BSD)",
  platforms: BSD,
  aliases: ["kldunload", "kldstat"],
  baseCapabilities: ["system.config", "proc.privileged"],
  baseRisk: "crítico",
  handler: () => undefined,
};

const bsdSysrc: CommandSpec = {
  id: "sysrc",
  summary: "Configura rc.conf (BSD)",
  platforms: BSD,
  baseCapabilities: ["system.config"],
  handler: (ctx) => {
    if (ctx.args.some((word) => ["-n", "-N", "-a", "-A"].includes(word.text))) {
      ctx.add("system.info", "bajo", "consulta configuración rc.conf");
      return;
    }
    ctx.add("system.config", "alto", "modifica la configuración de arranque");
  },
};

export const bsdCommands: CommandSpec[] = [
  bsdPackage,
  bsdPf,
  bsdKld,
  bsdSysrc,
  info("fstat", "Archivos abiertos (BSD)", BSD, ["sockstat"], "proc.read"),
  {
    id: "truss",
    summary: "Traza procesos (BSD)",
    platforms: BSD,
    aliases: ["dtrace", "ktrace"],
    baseCapabilities: ["proc.read", "proc.privileged"],
    baseRisk: "alto",
    handler: () => undefined,
  },
  {
    id: "pw",
    summary: "Gestiona usuarios (BSD)",
    platforms: BSD,
    baseCapabilities: ["system.config"],
    handler: (ctx) => {
      const sub = first(ctx);
      if (["usershow", "groupshow", "userinfo"].includes(sub)) {
        ctx.add("system.info", "bajo", "consulta usuarios del sistema");
        return;
      }
      ctx.add("system.config", "alto", "modifica usuarios o grupos del sistema");
    },
  },
  {
    id: "vipw",
    summary: "Edita usuarios (BSD)",
    platforms: BSD,
    aliases: ["vigr"],
    baseCapabilities: ["system.config", "proc.privileged", "secrets.read"],
    baseRisk: "crítico",
    handler: () => undefined,
  },
  info("freebsd-version", "Versión de FreeBSD", ["freebsd"], undefined, "system.info"),
  packageManager("pkgin", "Gestor de paquetes pkgsrc", BSD),
  packageManager("pkg_add", "Gestor de paquetes BSD", BSD, ["pkg_delete", "pkg_info"]),
  serviceControl("rcctl", "Control de servicios (BSD)", BSD),
];
