/*
 * Comandos de sistema exclusivos de Linux/WSL.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Servicios systemd, módulos del kernel, cortafuegos, discos, sysctl y red.
 * macOS y Windows no deben resolver estos comandos.
 */
import type { CommandSpec } from "../../../registry/types";
import { LINUX_PLATFORMS } from "../../../paths/platform-groups";
import { nonOptionWords } from "../../util";

const LINUX = LINUX_PLATFORMS;

function serviceHandler(ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0]): void {
  const sub = nonOptionWords(ctx.args)[0]?.text.toLowerCase() || "";
  if (["status", "show", "is-active", "is-enabled", "is-failed", "list-units", "list-timers", "cat", "help", "version"].includes(sub)) {
    ctx.add("system.info", "bajo", `consulta el estado de servicios (${ctx.base} ${sub})`);
    return;
  }
  ctx.add("service.control", "alto", `gestiona servicios del sistema (${ctx.base} ${sub})`);
  ctx.add("system.config", "alto", `gestiona servicios del sistema (${ctx.base} ${sub})`);
  ctx.deny(`gestiona servicios o módulos del sistema (${ctx.base} ${sub})`);
}

function moduleHandler(ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0]): void {
  ctx.add("system.config", "crítico", "carga o descarga módulos del kernel");
  ctx.deny("carga o descarga módulos del kernel");
}

function firewallHandler(ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0]): void {
  ctx.add("system.config", "crítico", "modifica reglas de red del sistema");
  ctx.deny("modifica reglas de red del sistema");
}

function diskHandler(ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0]): void {
  ctx.add("disk.destroy", "crítico", "puede destruir sistemas de archivos o discos");
  ctx.deny("puede destruir sistemas de archivos o discos");
}

function sysctlHandler(ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0]): void {
  ctx.add("system.config", "alto", "modifica la configuración del sistema");
  ctx.deny("modifica la configuración del sistema");
}

const ipSpec: CommandSpec = {
  id: "ip",
  summary: "Configura la red del sistema",
  platforms: LINUX,
  aliases: ["ss"],
  baseCapabilities: ["net.listen"],
  handler: (ctx) => {
    const sub = nonOptionWords(ctx.args)[0]?.text.toLowerCase() || "";
    if (["addr", "a", "link", "l", "route", "r", "neigh", "n", "show", "list", "s"].includes(sub)) {
      ctx.add("fs.read", "bajo", "consulta la configuración de red");
      return;
    }
    ctx.add("system.config", "alto", "modifica la configuración de red");
    ctx.deny("modifica la configuración de red del sistema");
  },
};

export const linuxSystemSpecs: CommandSpec[] = [
  {
    id: "systemctl",
    summary: "Control de servicios systemd",
    platforms: LINUX,
    aliases: ["service"],
    handler: serviceHandler,
  },
  {
    id: "modprobe",
    summary: "Carga módulos del kernel",
    platforms: LINUX,
    aliases: ["insmod", "rmmod"],
    baseCapabilities: ["system.config", "proc.privileged"],
    handler: moduleHandler,
  },
  {
    id: "iptables",
    summary: "Reglas de firewall",
    platforms: LINUX,
    aliases: ["ip6tables", "ufw", "nft"],
    baseCapabilities: ["system.config", "net.listen"],
    handler: firewallHandler,
  },
  {
    id: "mkfs",
    summary: "Crea un sistema de archivos",
    platforms: LINUX,
    aliases: ["mkfs.ext4", "mkfs.xfs", "fdisk", "parted", "wipefs", "shred"],
    handler: diskHandler,
  },
  {
    id: "sysctl",
    summary: "Parámetros del kernel",
    platforms: LINUX,
    aliases: ["timedatectl", "hostnamectl", "localectl", "update-alternatives"],
    baseCapabilities: ["system.config"],
    handler: sysctlHandler,
  },
  {
    id: "journalctl",
    summary: "Lee el log del sistema",
    platforms: LINUX,
    baseCapabilities: ["fs.read"],
  },
  ipSpec,
];
