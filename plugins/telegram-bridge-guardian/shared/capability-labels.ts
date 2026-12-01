/*
 * Etiquetas humanas de capacidades para cualquier superficie del plugin.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { t, type I18nKey } from "./i18n/index";
import type { Capability } from "./capabilities";

const CAPABILITY_LABELS = {
  "fs.read": "permission.capability.read",
  "fs.write": "permission.capability.write",
  "fs.meta": "permission.capability.meta",
  "fs.delete": "permission.capability.delete",
  "disk.destroy": "permission.capability.disk",
  "proc.exec": "permission.capability.exec",
  "proc.inline": "permission.capability.inline",
  runtime: "permission.capability.runtime",
  "net.outbound": "permission.capability.network",
  "net.listen": "permission.capability.net_listen",
  tests: "permission.capability.tests",
  "pkg.install": "permission.capability.install",
  "pkg.publish": "permission.capability.publish",
  "system.config": "permission.capability.config",
  "system.power": "permission.capability.power",
  "proc.privileged": "permission.capability.privileged",
  "git.read": "permission.capability.git",
  "git.write": "permission.capability.git_write",
  "env.read": "permission.capability.env_read",
  "env.write": "permission.capability.env_write",
  "env.path": "permission.capability.env_path",
  "proc.read": "permission.capability.proc_read",
  "proc.signal": "permission.capability.proc_signal",
  "service.control": "permission.capability.service_control",
  "scheduled_task": "permission.capability.scheduled_task",
  "registry.write": "permission.capability.registry_write",
  "system.info": "permission.capability.system_info",
  "pkg.read": "permission.capability.pkg_read",
  "pkg.remove": "permission.capability.pkg_remove",
  "clipboard.read": "permission.capability.clipboard_read",
  "clipboard.write": "permission.capability.clipboard_write",
  "net.scan": "permission.capability.net_scan",
  "android.control": "permission.capability.android_control",
  "secrets.read": "permission.capability.secret",
  "outside.workspace": "permission.capability.outside",
  unknown: "permission.capability.unknown",
} as const satisfies Record<Capability, I18nKey>;

const LABELS: Record<Capability, I18nKey> = CAPABILITY_LABELS;

/** Etiquetas humanas, sin duplicados y en el orden recibido. */
export function capabilityLabels(capabilities: readonly string[]): string[] {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const capability of capabilities) {
    const key = LABELS[capability as Capability];
    if (!key || seen.has(key)) continue;
    seen.add(key);
    labels.push(t(key));
  }
  return labels;
}
