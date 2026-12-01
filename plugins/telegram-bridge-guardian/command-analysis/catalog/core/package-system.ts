/*
 * Gestores de paquetes del sistema operativo.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El handler es común; cada familia declara su plataforma. Así `apt` no
 * resuelve en macOS ni `brew` en Windows.
 */
import type { CommandSpec } from "../../registry/types";
import { nonOptionWords } from "../util";

export function packageSystemHandler(
  ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0],
): void {
  const sub = nonOptionWords(ctx.args)[0]?.text.toLowerCase() || "";
  if (["list", "search", "show", "info", "--version", "query", "-q", "-l", "ls"].includes(sub)) {
    ctx.add("pkg.read", "bajo", `consulta paquetes (${ctx.base} ${sub || "list"})`);
    return;
  }
  if (["remove", "purge", "uninstall", "autoremove", "clean", "erase", "del", "-r", "-rs"].includes(sub)) {
    ctx.add("pkg.remove", "alto", `desinstala o limpia paquetes (${ctx.base} ${sub})`);
    ctx.add("system.config", "alto", "modifica el software del sistema");
    return;
  }
  if (["publish", "push"].includes(sub)) {
    ctx.add("pkg.publish", "crítico", `publica paquetes (${ctx.base} ${sub})`);
    ctx.deny("publica un paquete en un registro remoto");
    return;
  }
  ctx.add("pkg.install", "alto", `instala, actualiza o elimina paquetes del sistema (${ctx.base} ${sub || "install"})`);
  ctx.add("system.config", "alto", "modifica el software del sistema");
}

export function packageSystemSpec(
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
    handler: packageSystemHandler,
  };
}
