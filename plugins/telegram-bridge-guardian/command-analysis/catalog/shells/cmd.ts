/*
 * Builtins de cmd.exe.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * `start` y `call` no son ejecutables del PATH: solo existen dentro de cmd.
 * `start` también es alias de `Start-Process` en PowerShell, por eso declara
 * ambos dialectos. El parser de cmd los marca como no verificables; el
 * catálogo queda para PowerShell y para futuras mejoras del parser.
 */
import type { CommandSpec } from "../../registry/types";
import { WINDOWS_PLATFORMS } from "../../paths/platform-groups";

export const cmdShellCommands: CommandSpec[] = [
  {
    id: "start",
    summary: "Inicia un programa o documento",
    platforms: WINDOWS_PLATFORMS,
    dialects: ["cmd", "powershell", "pwsh"],
    baseCapabilities: ["proc.exec"],
    baseRisk: "alto",
    delegate: { mode: "shell", skipOptions: true },
  },
  {
    id: "call",
    summary: "Invoca otro script o comando",
    platforms: WINDOWS_PLATFORMS,
    dialects: ["cmd"],
    baseCapabilities: ["proc.exec"],
    baseRisk: "medio",
    delegate: { mode: "shell", skipOptions: true },
  },
];
