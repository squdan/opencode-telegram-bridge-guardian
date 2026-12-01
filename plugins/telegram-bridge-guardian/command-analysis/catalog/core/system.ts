/*
 * Comandos POSIX compartidos: montajes, discos, apagado y tareas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Se limitan a plataformas POSIX. Windows tiene sus propios `shutdown`,
 * `schtasks` y utilidades de disco en `catalog/os/windows.ts`.
 */
import type { CommandSpec } from "../../registry/types";
import { POSIX_NATIVE_PLATFORMS } from "../../paths/platform-groups";

const POSIX = POSIX_NATIVE_PLATFORMS;

function powerHandler(ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0]): void {
  ctx.add("system.power", "crítico", "apaga o reinicia el sistema");
  ctx.deny("apaga o reinicia el sistema");
}

const ddSpec: CommandSpec = {
  id: "dd",
  summary: "Copia datos a bajo nivel",
  platforms: POSIX,
  baseCapabilities: ["system.config"],
  handler: (ctx) => {
    for (const word of ctx.args) {
      if (word.text.startsWith("if=")) {
        ctx.inspectPath(word.text.slice(3), "read", "dd lee un dispositivo o archivo");
      }
      if (word.text.startsWith("of=")) {
        const target = word.text.slice(3);
        if (/^\/dev\/(?:sd|nvme|hd|vd|disk|mmcblk)/i.test(target)) {
          ctx.add("disk.destroy", "crítico", `dd escribe directamente sobre un dispositivo (${target})`, {
            target,
            targetKind: "file",
          });
          ctx.deny("dd escribe directamente sobre un dispositivo de bloque");
          continue;
        }
        ctx.inspectPath(target, "write", "dd escribe un archivo o dispositivo");
      }
    }
  },
};

export const systemSpecs: CommandSpec[] = [
  {
    id: "mount",
    summary: "Monta sistemas de archivos",
    platforms: POSIX,
    aliases: ["umount"],
    baseCapabilities: ["system.config"],
    handler: (ctx) => {
      ctx.add("system.config", "crítico", "monta o desmonta sistemas de archivos");
      ctx.deny("monta o desmonta sistemas de archivos");
    },
  },
  {
    id: "shutdown",
    summary: "Apaga el sistema",
    platforms: POSIX,
    aliases: ["reboot", "poweroff", "halt"],
    handler: powerHandler,
  },
  {
    id: "crontab",
    summary: "Edita tareas programadas",
    platforms: POSIX,
    aliases: ["at"],
    baseCapabilities: ["system.config"],
    handler: (ctx) => {
      if (ctx.args.some((word) => ["-l", "--list", "-n", "-V"].includes(word.text)) || ctx.args.length === 0) {
        ctx.add("system.info", "bajo", "consulta tareas programadas");
        return;
      }
      ctx.add("scheduled_task", "alto", "modifica tareas programadas del sistema");
      ctx.add("system.config", "crítico", "modifica tareas programadas del sistema");
      ctx.deny("modifica tareas programadas del sistema");
    },
  },
  {
    id: "chroot",
    summary: "Cambia la raíz del sistema",
    platforms: POSIX,
    baseCapabilities: ["system.config", "proc.privileged"],
    handler: (ctx) => {
      ctx.add("system.config", "crítico", "cambia la raíz del sistema");
      ctx.deny("cambia la raíz del sistema");
    },
  },
  ddSpec,
];
