/*
 * Registro del catálogo de comandos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Para añadir un comando: crea o edita un módulo de `catalog/` en su dominio
 * (`core/`, `apps/`, `shells/`, `os/` o `compat/`), exporta un CommandSpec y
 * añádelo a la lista correspondiente de este índice. No hay que tocar el
 * parser ni el analizador.
 */
import { commandRegistry } from "../registry/registry";
import { readCommands } from "./core/read";
import { writeCommands } from "./core/write";
import { shellCommands } from "./shells/interpreters";
import { gitSpec } from "./apps/git";
import { jvmSpecs } from "./apps/jvm";
import { searchSpecs } from "./apps/search";
import { packageSpecs } from "./apps/packages";
import { toolchainSpecs } from "./apps/toolchains";
import { networkSpecs } from "./core/network";
import { systemSpecs } from "./core/system";
import { corePackageSpecs } from "./core/packages";
import { linuxSystemSpecs } from "./os/linux/system";
import { linuxPackageSpecs } from "./os/linux/packages";
import { containerSpecs } from "./apps/containers";
import { archiveSpecs } from "./core/archives";
import { miscSpecs } from "./core/misc";
import { coreInfoSpecs } from "./core/info";
import { windowsCommands } from "./os/windows";
import { powershellCommands } from "./os/powershell";
import { cmdShellCommands } from "./shells/cmd";
import { darwinCommands } from "./os/darwin";
import { bsdCommands } from "./os/bsd";
import { androidCommands } from "./os/android";
import { pathToolSpecs } from "./compat/path-tools";

let registered = false;

export function registerCatalog(): void {
  if (registered) return;
  registered = true;
  commandRegistry.register(
    ...readCommands,
    ...writeCommands,
    ...shellCommands,
    gitSpec,
    ...jvmSpecs,
    ...searchSpecs,
    ...packageSpecs,
    ...toolchainSpecs,
    ...networkSpecs,
    ...systemSpecs,
    ...corePackageSpecs,
    ...linuxSystemSpecs,
    ...linuxPackageSpecs,
    ...containerSpecs,
    ...archiveSpecs,
    ...miscSpecs,
    ...coreInfoSpecs,
    ...windowsCommands,
    ...powershellCommands,
    ...cmdShellCommands,
    ...darwinCommands,
    ...bsdCommands,
    ...androidCommands,
    ...pathToolSpecs,
  );
  const errors = commandRegistry.validate();
  if (errors.length) {
    throw new Error(`catálogo de comandos inválido:\n- ${errors.join("\n- ")}`);
  }
}

export function catalogErrors(): string[] {
  registerCatalog();
  return commandRegistry.validate();
}
