/*
 * Cmdlets de PowerShell y PowerShell 7.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * PowerShell 7 (`pwsh`) se ejecuta en Windows, Linux y macOS. Por eso los
 * cmdlets multiplataforma no se limitan a `win32`: se limitan al dialecto
 * `powershell`/`pwsh`. Los módulos exclusivos de Windows conservan `platforms`.
 */
import type { CommandSpec } from "../../registry/types";
import { ALL_PLATFORMS, WINDOWS_PLATFORMS } from "../../paths/platform-groups";
import { nonOptionWords } from "../util";

const POWERSHELL_DIALECTS = ["powershell", "pwsh"];

const POWERSHELL_PATH_OPTIONS = ["-Path", "-LiteralPath", "-Destination", "-OutFile"];

const powershellCmdlet = (
  id: string,
  summary: string,
  capability: "fs.read" | "fs.write" | "fs.delete" | "system.info" | "proc.read" | "proc.signal",
  options: { aliases?: string[]; platforms?: string[] } = {},
): CommandSpec => ({
  id,
  summary,
  aliases: options.aliases,
  platforms: options.platforms ?? ALL_PLATFORMS,
  dialects: POWERSHELL_DIALECTS,
  baseCapabilities: [capability],
  handler: (ctx) => {
    if (capability === "system.info" || capability === "proc.read" || capability === "proc.signal") return;
    const baseEffect: "read" | "write" | "delete" =
      capability === "fs.delete" ? "delete" : capability === "fs.write" ? "write" : "read";
    const copyLike = id === "copy-item" || id === "move-item";
    for (let index = 0; index < ctx.args.length; index++) {
      const word = ctx.args[index]!;
      const option = POWERSHELL_PATH_OPTIONS.find(
        (name) => name.toLowerCase() === word.text.toLowerCase(),
      );
      if (!option) continue;
      const value = ctx.args[index + 1];
      if (!value) continue;
      let effect = baseEffect;
      if (option === "-Destination" || option === "-OutFile") effect = "write";
      if (copyLike) effect = option === "-Path" || option === "-LiteralPath" ? "read" : "write";
      ctx.inspectPath(value.text, effect, `${id} ${option}`);
      index += 1;
    }
    for (const word of nonOptionWords(ctx.args, POWERSHELL_PATH_OPTIONS)) {
      if (word.text.startsWith("-")) continue;
      ctx.inspectPath(word.text, copyLike ? "read" : baseEffect, `${id}`);
    }
  },
});

function powershellSystemCommand(
  id: string,
  summary: string,
  capabilities: CommandSpec["baseCapabilities"],
  options: { aliases?: string[]; platforms?: string[] } = {},
): CommandSpec {
  return {
    id,
    summary,
    aliases: options.aliases,
    platforms: options.platforms ?? WINDOWS_PLATFORMS,
    dialects: POWERSHELL_DIALECTS,
    baseCapabilities: capabilities,
    baseRisk: "alto",
    handler: () => undefined,
  };
}

function powershellSystemInfo(
  id: string,
  summary: string,
  options: { aliases?: string[]; platforms?: string[] } = {},
): CommandSpec {
  return {
    id,
    summary,
    aliases: options.aliases,
    platforms: options.platforms ?? WINDOWS_PLATFORMS,
    dialects: POWERSHELL_DIALECTS,
    baseCapabilities: ["system.info"],
    handler: () => undefined,
  };
}

export const powershellCommands: CommandSpec[] = [
  powershellCmdlet("get-content", "Lee archivos (PowerShell)", "fs.read"),
  powershellCmdlet("set-content", "Escribe archivos (PowerShell)", "fs.write"),
  powershellCmdlet("add-content", "Añade contenido (PowerShell)", "fs.write"),
  powershellCmdlet("out-file", "Escribe archivos (PowerShell)", "fs.write"),
  powershellCmdlet("remove-item", "Elimina archivos (PowerShell)", "fs.delete"),
  powershellCmdlet("copy-item", "Copia archivos (PowerShell)", "fs.write"),
  powershellCmdlet("move-item", "Mueve archivos (PowerShell)", "fs.write"),
  powershellCmdlet("new-item", "Crea archivos o directorios (PowerShell)", "fs.write"),
  powershellCmdlet("get-childitem", "Lista archivos (PowerShell)", "fs.read"),
  powershellCmdlet("get-item", "Obtiene un archivo (PowerShell)", "fs.read"),
  powershellCmdlet("get-process", "Lista procesos (PowerShell)", "proc.read"),
  powershellCmdlet("stop-process", "Termina procesos (PowerShell)", "proc.signal"),
  {
    id: "invoke-expression",
    summary: "Evalúa una expresión de PowerShell",
    aliases: ["iex"],
    platforms: ALL_PLATFORMS,
    dialects: POWERSHELL_DIALECTS,
    handler: (ctx) => {
      ctx.add("proc.exec", "alto", "evalúa código de PowerShell");
      ctx.add("proc.inline", "alto", "evalúa código inline de PowerShell");
      const expression = ctx.args.find((word) => !word.text.startsWith("-"))?.text;
      if (!expression || expression.includes("$")) {
        ctx.add("unknown", "medio", "la expresión de PowerShell es dinámica");
        return;
      }
      ctx.analyzeDialect("powershell", expression);
    },
  },
  {
    id: "invoke-webrequest",
    summary: "Descarga contenido remoto (PowerShell)",
    aliases: ["invoke-restmethod", "iwr", "irm"],
    platforms: ALL_PLATFORMS,
    dialects: POWERSHELL_DIALECTS,
    baseCapabilities: ["net.outbound"],
    handler: (ctx) => {
      const output = ctx.optionValue(["-OutFile", "-o"]);
      if (output) ctx.inspectPath(output, "write", "Invoke-WebRequest escribe la descarga");
    },
  },
  powershellSystemCommand("set-executionpolicy", "Cambia la política de ejecución (PowerShell)", [
    "system.config",
  ]),
  {
    id: "start-process",
    summary: "Inicia un proceso (PowerShell)",
    aliases: ["saps"],
    platforms: ALL_PLATFORMS,
    dialects: POWERSHELL_DIALECTS,
    baseCapabilities: ["proc.exec"],
    baseRisk: "alto",
    handler: (ctx) => {
      if (ctx.args.some((word) => /runas/i.test(word.text))) {
        ctx.add("proc.privileged", "crítico", "inicia un proceso con privilegios elevados");
        ctx.deny("inicia un proceso con privilegios elevados");
      }
    },
  },
  powershellSystemCommand("register-scheduledtask", "Registra una tarea programada (PowerShell)", [
    "scheduled_task",
    "system.config",
  ]),
  {
    id: "set-itemproperty",
    summary: "Modifica propiedades del registro o archivos (PowerShell)",
    aliases: ["new-itemproperty", "remove-itemproperty"],
    platforms: ALL_PLATFORMS,
    dialects: POWERSHELL_DIALECTS,
    handler: (ctx) => {
      const path = ctx.optionValue(["-Path", "-LiteralPath"]);
      if (path && /^(?:HKLM|HKCU|HKCR|HKU|HKCC):/i.test(path)) {
        ctx.add("registry.write", "alto", "modifica el registro de Windows");
        ctx.add("system.config", "alto", "modifica la configuración del sistema");
        return;
      }
      if (path) ctx.inspectPath(path, "write", "Set-ItemProperty modifica un archivo");
      ctx.add("fs.meta", "medio", "modifica metadatos o propiedades");
    },
  },
  powershellSystemCommand("stop-computer", "Apaga el equipo", ["system.power"]),
  powershellSystemCommand("restart-computer", "Reinicia el equipo", ["system.power"]),
  powershellSystemCommand("clear-disk", "Borra un disco", ["disk.destroy", "system.config"]),
  powershellSystemCommand("format-volume", "Formatea un volumen", ["disk.destroy", "system.config"]),
  powershellSystemInfo("get-disk", "Información de discos"),
  powershellSystemInfo("get-volume", "Información de volúmenes"),
  {
    id: "test-netconnection",
    summary: "Comprueba conectividad (PowerShell)",
    aliases: ["tnc"],
    platforms: WINDOWS_PLATFORMS,
    dialects: POWERSHELL_DIALECTS,
    baseCapabilities: ["net.outbound"],
    handler: () => undefined,
  },
  {
    id: "new-netfirewallrule",
    summary: "Crea una regla de cortafuegos (PowerShell)",
    platforms: WINDOWS_PLATFORMS,
    dialects: POWERSHELL_DIALECTS,
    baseCapabilities: ["system.config", "net.listen"],
    baseRisk: "alto",
    handler: () => undefined,
  },
  {
    id: "get-clipboard",
    summary: "Lee el portapapeles (PowerShell)",
    platforms: ALL_PLATFORMS,
    dialects: POWERSHELL_DIALECTS,
    baseCapabilities: ["clipboard.read"],
    handler: () => undefined,
  },
  {
    id: "set-clipboard",
    summary: "Escribe el portapapeles (PowerShell)",
    platforms: ALL_PLATFORMS,
    dialects: POWERSHELL_DIALECTS,
    baseCapabilities: ["clipboard.write"],
    handler: () => undefined,
  },
  powershellSystemInfo("get-computerinfo", "Información del equipo (PowerShell)"),
];
