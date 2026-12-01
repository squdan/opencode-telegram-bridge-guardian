/*
 * Vocabulario de capacidades y su metadata estructural.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Vive en `shared/` para que el analizador, la política y la presentación usen
 * exactamente el mismo tipo sin dependencias cruzadas.
 */

export type CapabilityRisk = "bajo" | "medio" | "alto" | "crítico";

export const CAPABILITY_DESCRIPTORS = {
  "fs.read": { structural: true, defaultRisk: "bajo" },
  "fs.write": { structural: false, defaultRisk: "medio" },
  "fs.delete": { structural: false, defaultRisk: "alto" },
  "fs.meta": { structural: true, defaultRisk: "medio" },
  "net.outbound": { structural: false, defaultRisk: "medio" },
  "net.listen": { structural: false, defaultRisk: "medio" },
  "proc.exec": { structural: false, defaultRisk: "medio" },
  "proc.inline": { structural: true, defaultRisk: "medio" },
  "proc.privileged": { structural: false, defaultRisk: "crítico" },
  tests: { structural: true, defaultRisk: "medio" },
  runtime: { structural: true, defaultRisk: "medio" },
  "pkg.install": { structural: false, defaultRisk: "medio" },
  "pkg.publish": { structural: false, defaultRisk: "crítico" },
  "git.read": { structural: true, defaultRisk: "bajo" },
  "git.write": { structural: false, defaultRisk: "medio" },
  "system.config": { structural: false, defaultRisk: "alto" },
  "system.power": { structural: false, defaultRisk: "crítico" },
  "disk.destroy": { structural: false, defaultRisk: "crítico" },
  "env.read": { structural: false, defaultRisk: "bajo" },
  "env.write": { structural: false, defaultRisk: "bajo" },
  "env.path": { structural: true, defaultRisk: "medio" },
  "proc.read": { structural: true, defaultRisk: "bajo" },
  "proc.signal": { structural: false, defaultRisk: "alto" },
  "service.control": { structural: false, defaultRisk: "alto" },
  "scheduled_task": { structural: false, defaultRisk: "alto" },
  "registry.write": { structural: false, defaultRisk: "alto" },
  "system.info": { structural: true, defaultRisk: "bajo" },
  "pkg.read": { structural: true, defaultRisk: "bajo" },
  "pkg.remove": { structural: false, defaultRisk: "alto" },
  "clipboard.read": { structural: true, defaultRisk: "medio" },
  "clipboard.write": { structural: false, defaultRisk: "bajo" },
  "net.scan": { structural: false, defaultRisk: "alto" },
  "android.control": { structural: false, defaultRisk: "alto" },
  "secrets.read": { structural: false, defaultRisk: "crítico" },
  "outside.workspace": { structural: false, defaultRisk: "alto" },
  unknown: { structural: false, defaultRisk: "medio" },
} as const satisfies Record<string, { structural: boolean; defaultRisk: CapabilityRisk }>;

export type Capability = keyof typeof CAPABILITY_DESCRIPTORS;

export function isCapability(value: string): value is Capability {
  return Object.prototype.hasOwnProperty.call(CAPABILITY_DESCRIPTORS, value);
}

export function capabilityDescriptor(
  capability: Capability,
): (typeof CAPABILITY_DESCRIPTORS)[Capability] {
  return CAPABILITY_DESCRIPTORS[capability];
}

export function isStructuralCapability(capability: Capability): boolean {
  return CAPABILITY_DESCRIPTORS[capability].structural;
}
