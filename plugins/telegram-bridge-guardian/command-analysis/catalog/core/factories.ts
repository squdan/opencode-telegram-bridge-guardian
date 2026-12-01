/*
 * Factorías compartidas del catálogo.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Solo construyen `CommandSpec` a partir de datos. No deciden plataforma ni
 * dialecto: eso lo declara cada módulo de sistema operativo o aplicación.
 */
import type { CommandSpec } from "../../registry/types";
import { nonOptionWords } from "../util";

type Handler = NonNullable<CommandSpec["handler"]>;
export type Context = Parameters<Handler>[0];

export function first(ctx: Context): string {
  return nonOptionWords(ctx.args)[0]?.text.toLowerCase() || "";
}

export function packageManager(
  id: string,
  summary: string,
  platforms: string[],
  aliases?: string[],
): CommandSpec {
  return {
    id,
    summary,
    aliases,
    platforms,
    handler: (ctx) => {
      const sub = first(ctx);
      if (["list", "search", "show", "info", "view", "query", "ls", "-l", "-q"].includes(sub)) {
        ctx.add("pkg.read", "bajo", `consulta paquetes (${ctx.base} ${sub})`);
        return;
      }
      if (["remove", "uninstall", "purge", "autoremove", "clean", "erase", "del", "-r", "-rs", "-R"].includes(sub)) {
        ctx.add("pkg.remove", "alto", `desinstala o limpia paquetes (${ctx.base} ${sub})`);
        return;
      }
      if (["publish", "push"].includes(sub)) {
        ctx.add("pkg.publish", "crítico", `publica paquetes (${ctx.base} ${sub})`);
        ctx.deny("publica un paquete en un registro remoto");
        return;
      }
      if (["install", "add", "upgrade", "update", "sync", "-S", "reinstall"].includes(sub)) {
        ctx.add("pkg.install", "medio", `instala o actualiza paquetes (${ctx.base} ${sub})`);
        return;
      }
      ctx.add("unknown", "medio", `operación de ${ctx.base} no analizada (${sub || "sin subcomando"})`);
    },
  };
}

export function info(
  id: string,
  summary: string,
  platforms: string[] | undefined,
  aliases?: string[],
  capability: "proc.read" | "system.info" | "pkg.read" = "system.info",
): CommandSpec {
  return {
    id,
    summary,
    aliases,
    platforms,
    baseCapabilities: [capability],
    handler: () => undefined,
  };
}

export function clipboardRead(
  id: string,
  summary: string,
  platforms: string[] | undefined,
  aliases?: string[],
): CommandSpec {
  return {
    id,
    summary,
    aliases,
    platforms,
    baseCapabilities: ["clipboard.read"],
    handler: () => undefined,
  };
}

export function clipboardWrite(
  id: string,
  summary: string,
  platforms: string[] | undefined,
  aliases?: string[],
): CommandSpec {
  return {
    id,
    summary,
    aliases,
    platforms,
    baseCapabilities: ["clipboard.write"],
    handler: () => undefined,
  };
}

export function serviceControl(
  id: string,
  summary: string,
  platforms: string[],
  aliases?: string[],
): CommandSpec {
  return {
    id,
    summary,
    aliases,
    platforms,
    handler: (ctx) => {
      const sub = first(ctx);
      if (["status", "list", "print", "show", "help", "version", "-l"].includes(sub)) {
        ctx.add("system.info", "bajo", `consulta servicios (${ctx.base} ${sub})`);
        return;
      }
      ctx.add("service.control", "alto", `controla servicios (${ctx.base} ${sub || "start"})`);
      ctx.add("system.config", "alto", `controla servicios (${ctx.base} ${sub || "start"})`);
    },
  };
}
