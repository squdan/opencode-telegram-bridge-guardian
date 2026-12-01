/*
 * Gestores de paquetes portables.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Homebrew existe en macOS y Linux/WSL, pero no en Windows nativo. Se declara
 * aquí porque no pertenece a una única familia de plataforma.
 */
import type { CommandSpec } from "../../registry/types";
import { DARWIN_PLATFORMS, LINUX_PLATFORMS } from "../../paths/platform-groups";
import { packageSystemSpec } from "./package-system";

export const corePackageSpecs: CommandSpec[] = [
  packageSystemSpec("brew", "Homebrew", [...DARWIN_PLATFORMS, ...LINUX_PLATFORMS]),
];
