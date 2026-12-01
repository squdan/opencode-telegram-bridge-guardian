/*
 * Política declarativa por capacidad.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * `satisfies Record<Capability, ...>` obliga al compilador a revisar esta tabla
 * cuando se añade una capacidad al motor de análisis.
 */
import type { Capability } from "../../shared/capabilities";

export type AutoApprovalCategory =
  | "read"
  | "edit"
  | "delete"
  | "tests"
  | "runtime"
  | "bash"
  | "network"
  | "install"
  | "config"
  | "toolchain"
  | "inspect";

export type LlmAuthority = "local" | "advisory-medium" | "risk";

export type CapabilityPolicy = {
  category: AutoApprovalCategory | null;
  neverAutoApprove: boolean;
  llmAuthority: LlmAuthority;
  /** Si false, no aparece en el resumen de activación de la categoría. */
  summary?: boolean;
};

export const CAPABILITY_POLICY = {
  "fs.read": { category: "read", neverAutoApprove: false, llmAuthority: "local" },
  "fs.write": { category: "edit", neverAutoApprove: false, llmAuthority: "risk" },
  "fs.delete": { category: "delete", neverAutoApprove: false, llmAuthority: "risk" },
  "fs.meta": { category: "edit", neverAutoApprove: false, llmAuthority: "local" },
  "net.outbound": { category: "network", neverAutoApprove: false, llmAuthority: "risk" },
  "net.listen": { category: "network", neverAutoApprove: false, llmAuthority: "risk", summary: false },
  "proc.exec": { category: "bash", neverAutoApprove: false, llmAuthority: "advisory-medium" },
  "proc.inline": { category: "bash", neverAutoApprove: false, llmAuthority: "local" },
  "proc.privileged": { category: "config", neverAutoApprove: true, llmAuthority: "risk" },
  tests: { category: "tests", neverAutoApprove: false, llmAuthority: "local" },
  runtime: { category: "runtime", neverAutoApprove: false, llmAuthority: "local" },
  "pkg.install": { category: "install", neverAutoApprove: false, llmAuthority: "risk" },
  "pkg.publish": { category: "install", neverAutoApprove: true, llmAuthority: "risk" },
  "git.read": { category: "read", neverAutoApprove: false, llmAuthority: "local", summary: false },
  "git.write": { category: "config", neverAutoApprove: false, llmAuthority: "risk" },
  "system.config": { category: "config", neverAutoApprove: false, llmAuthority: "risk" },
  "system.power": { category: "config", neverAutoApprove: true, llmAuthority: "risk" },
  "disk.destroy": { category: "config", neverAutoApprove: true, llmAuthority: "risk" },
  "env.read": { category: "config", neverAutoApprove: false, llmAuthority: "advisory-medium" },
  "env.write": { category: "config", neverAutoApprove: false, llmAuthority: "risk" },
  "env.path": { category: "toolchain", neverAutoApprove: false, llmAuthority: "local" },
  "proc.read": { category: "inspect", neverAutoApprove: true, llmAuthority: "local", summary: false },
  "proc.signal": { category: null, neverAutoApprove: true, llmAuthority: "risk", summary: false },
  "service.control": { category: null, neverAutoApprove: true, llmAuthority: "risk", summary: false },
  "scheduled_task": { category: null, neverAutoApprove: true, llmAuthority: "risk", summary: false },
  "registry.write": { category: null, neverAutoApprove: true, llmAuthority: "risk", summary: false },
  "system.info": { category: "inspect", neverAutoApprove: true, llmAuthority: "local", summary: false },
  "pkg.read": { category: "inspect", neverAutoApprove: true, llmAuthority: "local", summary: false },
  "pkg.remove": { category: null, neverAutoApprove: true, llmAuthority: "risk", summary: false },
  "clipboard.read": { category: "inspect", neverAutoApprove: true, llmAuthority: "local", summary: false },
  "clipboard.write": { category: null, neverAutoApprove: true, llmAuthority: "risk", summary: false },
  "net.scan": { category: null, neverAutoApprove: true, llmAuthority: "risk", summary: false },
  "android.control": { category: null, neverAutoApprove: true, llmAuthority: "risk", summary: false },
  "secrets.read": { category: null, neverAutoApprove: true, llmAuthority: "risk" },
  "outside.workspace": { category: null, neverAutoApprove: true, llmAuthority: "local" },
  unknown: { category: null, neverAutoApprove: true, llmAuthority: "local" },
} as const satisfies Record<Capability, CapabilityPolicy>;

export function categoryOf(capability: Capability): AutoApprovalCategory | null {
  return CAPABILITY_POLICY[capability].category;
}

export function neverAutoApprove(capability: Capability): boolean {
  return CAPABILITY_POLICY[capability].neverAutoApprove;
}

export function llmAuthorityOf(capability: Capability): LlmAuthority {
  return CAPABILITY_POLICY[capability].llmAuthority;
}

export function capabilitiesForCategories(
  categories: readonly AutoApprovalCategory[],
): Capability[] {
  const result: Capability[] = [];
  const seen = new Set<Capability>();
  const entries = Object.entries(CAPABILITY_POLICY) as Array<[Capability, CapabilityPolicy]>;
  for (const category of categories) {
    for (const [capability, policy] of entries) {
      if (policy.category !== category) continue;
      if (policy.neverAutoApprove || policy.summary === false) continue;
      if (seen.has(capability)) continue;
      seen.add(capability);
      result.push(capability);
    }
  }
  return result;
}

export function neverAutoApproveCapabilities(): Capability[] {
  return (Object.entries(CAPABILITY_POLICY) as Array<[Capability, CapabilityPolicy]>)
    .filter(([, policy]) => policy.neverAutoApprove)
    .map(([capability]) => capability);
}
