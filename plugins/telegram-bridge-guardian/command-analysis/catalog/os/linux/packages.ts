/*
 * Gestores de paquetes de distribuciones Linux.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Todos se limitan a Linux/WSL. Windows y macOS tienen sus propios gestores.
 */
import type { CommandSpec } from "../../../registry/types";
import { LINUX_PLATFORMS } from "../../../paths/platform-groups";
import { packageSystemSpec } from "../../core/package-system";

export const linuxPackageSpecs: CommandSpec[] = [
  packageSystemSpec("apt", "Gestor de paquetes Debian/Ubuntu", LINUX_PLATFORMS, [
    "apt-get",
    "dpkg",
    "aptitude",
  ]),
  packageSystemSpec("dnf", "Gestor de paquetes Fedora/RHEL", LINUX_PLATFORMS, ["yum", "rpm"]),
  packageSystemSpec("pacman", "Gestor de paquetes Arch", LINUX_PLATFORMS),
  packageSystemSpec("zypper", "Gestor de paquetes SUSE", LINUX_PLATFORMS),
  packageSystemSpec("apk", "Gestor de paquetes Alpine", LINUX_PLATFORMS),
  packageSystemSpec("emerge", "Gestor de paquetes Gentoo", LINUX_PLATFORMS),
  packageSystemSpec("snap", "Paquetes Snap", LINUX_PLATFORMS),
  packageSystemSpec("flatpak", "Paquetes Flatpak", LINUX_PLATFORMS),
  packageSystemSpec("nix", "Gestor de paquetes Nix", LINUX_PLATFORMS, ["nix-env"]),
];
