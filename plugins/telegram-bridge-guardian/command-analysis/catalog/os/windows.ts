/*
 * Comandos nativos de Windows (cmd.exe y utilidades del sistema).
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Solo entran aquí herramientas propias de Windows. Los cmdlets de PowerShell
 * viven en `powershell.ts` y los builtins de cmd en `shells/cmd.ts`.
 */
import type { CommandSpec } from "../../registry/types";
import { WINDOWS_PLATFORMS } from "../../paths/platform-groups";
import { clipboardWrite, info, packageManager } from "../core/factories";
import { nonOptionWords } from "../util";

const WINDOWS = WINDOWS_PLATFORMS;

function readOnly(id: string, summary: string, aliases?: string[]): CommandSpec {
  return {
    id,
    summary,
    aliases,
    platforms: WINDOWS,
    baseCapabilities: ["fs.read"],
    handler: (ctx) => {
      for (const word of nonOptionWords(ctx.args, ["/a", "/o", "/s", "/t", "/c", "/b"])) {
        if (word.text.startsWith("/") || word.text.startsWith("-")) continue;
        ctx.inspectPath(word.text, "read", `lectura (${ctx.base})`);
      }
    },
  };
}

function writePaths(id: string, summary: string, aliases?: string[]): CommandSpec {
  return {
    id,
    summary,
    aliases,
    platforms: WINDOWS,
    baseCapabilities: ["fs.write"],
    handler: (ctx) => {
      for (const word of nonOptionWords(ctx.args, ["/a", "/o", "/s", "/t", "/d", "/y", "/b", "/i"])) {
        if (word.text.startsWith("/") || word.text.startsWith("-")) continue;
        ctx.inspectPath(word.text, "write", `escritura (${ctx.base})`);
      }
    },
  };
}

function deletePaths(id: string, summary: string, aliases?: string[]): CommandSpec {
  return {
    id,
    summary,
    aliases,
    platforms: WINDOWS,
    baseCapabilities: ["fs.delete", "fs.write"],
    baseRisk: "alto",
    handler: (ctx) => {
      const words = nonOptionWords(ctx.args, ["/a", "/o", "/s", "/q", "/f"]);
      for (const word of words) {
        if (word.text.startsWith("/") || word.text.startsWith("-")) continue;
        if (["/", "\\", "C:\\", "C:/", "%USERPROFILE%", "$env:USERPROFILE"].includes(word.text)) {
          ctx.deny(`el borrado apunta a una raíz amplia (${word.text})`);
          continue;
        }
        ctx.inspectPath(word.text, "delete", `borrado (${ctx.base})`);
      }
    },
  };
}

function systemCommand(
  id: string,
  summary: string,
  capabilities: CommandSpec["baseCapabilities"],
  aliases?: string[],
): CommandSpec {
  return {
    id,
    summary,
    aliases,
    platforms: WINDOWS,
    baseCapabilities: capabilities,
    baseRisk: "alto",
    handler: () => undefined,
  };
}

const registrySpec: CommandSpec = {
  id: "reg",
  summary: "Editor del registro de Windows",
  platforms: WINDOWS,
  handler: (ctx) => {
    const sub = nonOptionWords(ctx.args)[0]?.text.toLowerCase() || "";
    if (["query", "export", "print"].includes(sub)) {
      ctx.add("system.info", "bajo", `consulta el registro (reg ${sub})`);
      return;
    }
    ctx.add("registry.write", "alto", `modifica el registro (reg ${sub || "add"})`);
    ctx.add("system.config", "alto", "modifica la configuración del sistema");
  },
};

const taskkillSpec: CommandSpec = {
  id: "taskkill",
  summary: "Termina procesos",
  platforms: WINDOWS,
  handler: (ctx) => {
    ctx.add("proc.signal", "alto", "termina procesos de Windows");
    if (ctx.args.some((word) => word.text.toLowerCase() === "/im")) {
      ctx.add("proc.signal", "alto", "termina procesos por nombre");
    }
  },
};

const setxSpec: CommandSpec = {
  id: "setx",
  summary: "Define variables de entorno persistentes",
  platforms: WINDOWS,
  handler: (ctx) => {
    const name = nonOptionWords(ctx.args)[0]?.text || "";
    ctx.add("env.write", "medio", `define una variable de entorno persistente (${name})`, {
      target: name,
      targetKind: "environment",
    });
    ctx.add("system.config", "alto", "modifica el entorno persistente del usuario o sistema");
  },
};

const robocopySpec: CommandSpec = {
  id: "robocopy",
  summary: "Copia árboles de Windows",
  platforms: WINDOWS,
  baseCapabilities: ["fs.write"],
  baseRisk: "medio",
  handler: (ctx) => {
    const mirror = ctx.args.some((word) => ["/mir", "/purge"].includes(word.text.toLowerCase()));
    if (mirror) {
      ctx.add("fs.delete", "alto", "robocopy /MIR o /PURGE elimina archivos del destino");
    }
    const words = ctx.args.filter((word) => !word.text.startsWith("/") && !word.text.startsWith("-"));
    const source = words[0];
    const destination = words[1];
    if (source) ctx.inspectPath(source.text, "read", "origen de robocopy");
    if (destination) ctx.inspectPath(destination.text, "write", "destino de robocopy");
  },
};

export const windowsCommands: CommandSpec[] = [
  readOnly("type", "Muestra archivos (cmd)"),
  readOnly("dir", "Lista directorios (cmd)"),
  readOnly("where", "Localiza ejecutables (cmd)", ["where.exe"]),
  readOnly("findstr", "Busca texto (cmd)"),
  readOnly("more", "Paginador (cmd)"),
  readOnly("certutil", "Utilidad de certificados (solo lectura de hash)"),
  systemCommand("attrib", "Atributos de archivos (cmd)", ["fs.meta"]),
  writePaths("copy", "Copia archivos (cmd)"),
  writePaths("xcopy", "Copia árboles (cmd)"),
  robocopySpec,
  writePaths("move", "Mueve archivos (cmd)"),
  writePaths("mkdir", "Crea directorios (cmd)"),
  writePaths("md", "Crea directorios (cmd)"),
  writePaths("ren", "Renombra archivos (cmd)"),
  writePaths("rename", "Renombra archivos (cmd)"),
  writePaths("mklink", "Crea enlaces simbólicos (cmd)"),
  deletePaths("del", "Elimina archivos (cmd)"),
  deletePaths("erase", "Elimina archivos (cmd)"),
  deletePaths("rd", "Elimina directorios (cmd)"),
  deletePaths("rmdir", "Elimina directorios (cmd)"),
  registrySpec,
  systemCommand("sc", "Control de servicios", ["service.control", "system.config"]),
  systemCommand("net", "Gestión de red y usuarios", ["system.config", "net.outbound"], ["net.exe"]),
  systemCommand("schtasks", "Programador de tareas", ["scheduled_task", "system.config"]),
  systemCommand("bcdedit", "Configuración de arranque", ["system.config", "system.power"]),
  systemCommand("shutdown", "Apaga o reinicia", ["system.power"], ["reboot"]),
  systemCommand("wmic", "Instrumentación de Windows", ["system.info", "system.config"]),
  systemCommand("icacls", "Permisos de archivos", ["fs.meta", "fs.write"]),
  systemCommand("takeown", "Toma de posesión", ["fs.meta", "fs.write"]),
  systemCommand("cipher", "Cifrado de archivos", ["fs.meta"]),
  systemCommand("chkdsk", "Comprueba discos", ["system.info", "fs.meta"]),
  systemCommand("diskpart", "Particiones de disco", ["disk.destroy", "system.config"]),
  systemCommand("format", "Formatea volúmenes", ["disk.destroy", "system.config"]),
  systemCommand("netsh", "Configuración de red", ["system.config", "net.listen"]),
  systemCommand("curl", "Descarga HTTP", ["net.outbound"]),
  systemCommand("bitsadmin", "Transferencia en segundo plano", ["net.outbound"]),
  systemCommand("ftp", "Cliente FTP", ["net.outbound"]),
  taskkillSpec,
  setxSpec,
  info("tasklist", "Lista procesos", WINDOWS, undefined, "system.info"),
  info("systeminfo", "Información del sistema", WINDOWS, undefined, "system.info"),
  info("whoami", "Identidad actual", WINDOWS, undefined, "system.info"),
  info("ver", "Versión de Windows", WINDOWS, undefined, "system.info"),
  info("vol", "Volumen actual", WINDOWS, undefined, "system.info"),
  packageManager("winget", "Gestor de paquetes de Windows", WINDOWS),
  packageManager("choco", "Chocolatey", WINDOWS, ["chocolatey"]),
  packageManager("scoop", "Scoop", WINDOWS),
  packageManager("nuget", "NuGet", WINDOWS),
  clipboardWrite("clip", "Escribe el portapapeles de Windows", WINDOWS, ["clip.exe"]),
];
