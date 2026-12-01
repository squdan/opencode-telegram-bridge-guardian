/*
 * Códigos estables de los motivos del analizador.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El analizador produce motivos legibles en castellano. Este catálogo los
 * clasifica en códigos estables para que los informes y la presentación no
 * dependan del texto: el código y sus parámetros son el dato canónico y el
 * texto queda como respaldo técnico.
 */
import type { Capability } from "../../shared/capabilities";

export const REASON_CODES = [
  "path.read",
  "path.write",
  "path.delete",
  "path.meta",
  "path.dynamic",
  "path.glob",
  "path.toolchain",
  "command.unknown",
  "command.dynamic",
  "command.glob",
  "command.dialect",
  "command.depth",
  "command.empty",
  "command.allow",
  "command.review",
  "command.denied",
  "env.path",
  "env.read",
  "env.write",
  "proc.exec",
  "proc.inline",
  "proc.privileged",
  "proc.read",
  "proc.signal",
  "net.outbound",
  "net.listen",
  "net.scan",
  "pkg.install",
  "pkg.publish",
  "pkg.read",
  "pkg.remove",
  "git.read",
  "git.write",
  "fs.read",
  "fs.write",
  "fs.delete",
  "fs.meta",
  "tests",
  "runtime",
  "system.info",
  "system.config",
  "system.power",
  "disk.destroy",
  "service.control",
  "scheduled.task",
  "registry.write",
  "clipboard.read",
  "clipboard.write",
  "android.control",
  "secrets.read",
  "outside.workspace",
  "unknown",
] as const;

export type ReasonCode = (typeof REASON_CODES)[number];

export type ReasonParams = Record<string, string>;

export type ReasonDescriptor = {
  code: ReasonCode;
  params: ReasonParams;
};

const CAPABILITY_CODE: Record<Capability, ReasonCode> = {
  "fs.read": "fs.read",
  "fs.write": "fs.write",
  "fs.delete": "fs.delete",
  "fs.meta": "fs.meta",
  "net.outbound": "net.outbound",
  "net.listen": "net.listen",
  "net.scan": "net.scan",
  "proc.exec": "proc.exec",
  "proc.inline": "proc.inline",
  "proc.privileged": "proc.privileged",
  "proc.read": "proc.read",
  "proc.signal": "proc.signal",
  tests: "tests",
  runtime: "runtime",
  "pkg.install": "pkg.install",
  "pkg.publish": "pkg.publish",
  "pkg.read": "pkg.read",
  "pkg.remove": "pkg.remove",
  "git.read": "git.read",
  "git.write": "git.write",
  "system.config": "system.config",
  "system.info": "system.info",
  "system.power": "system.power",
  "disk.destroy": "disk.destroy",
  "service.control": "service.control",
  scheduled_task: "scheduled.task",
  "registry.write": "registry.write",
  "env.read": "env.read",
  "env.write": "env.write",
  "env.path": "env.path",
  "clipboard.read": "clipboard.read",
  "clipboard.write": "clipboard.write",
  "android.control": "android.control",
  "secrets.read": "secrets.read",
  "outside.workspace": "outside.workspace",
  unknown: "unknown",
};

const PATH_RULES: Array<{ pattern: RegExp; code: ReasonCode }> = [
  { pattern: /^lectura \((.+)\)$/, code: "path.read" },
  { pattern: /^escritura \((.+)\)$/, code: "path.write" },
  { pattern: /^borrado \((.+)\)$/, code: "path.delete" },
  { pattern: /^metadatos \((.+)\)$/, code: "path.meta" },
  {
    pattern: /^PATH antepone una ruta de toolchain no declarada \((.+)\)$/,
    code: "path.toolchain",
  },
];

const UNKNOWN_RULES: Array<{ pattern: RegExp; code: ReasonCode }> = [
  { pattern: /comodines/i, code: "command.glob" },
  { pattern: /expansi[oó]n din[aá]mica/i, code: "command.dynamic" },
  { pattern: /dialecto/i, code: "command.dialect" },
  { pattern: /anidamiento/i, code: "command.depth" },
  { pattern: /rutas? (?:de escritura )?din[aá]micas?/i, code: "path.dynamic" },
  {
    pattern: /no se pudo obtener el comando|sin comando|no se pudo determinar/i,
    code: "command.empty",
  },
  { pattern: /no se pudieron verificar las rutas/i, code: "command.unknown" },
  { pattern: /comando no analizado|operaci[oó]n de .* no analizada/i, code: "command.unknown" },
];

function targetOf(message: string, fallback?: string): string {
  if (fallback) return fallback;
  const match = message.match(/\(([^()]*)\)\s*$/);
  return match?.[1]?.trim() || "";
}

/**
 * Clasifica un motivo ya generado. Es determinista y no consulta i18n: solo
 * devuelve el código y los parámetros que la presentación puede traducir.
 */
export function classifyReason(
  capability: Capability,
  message: string,
  target?: string,
): ReasonDescriptor {
  const text = String(message || "").trim();
  for (const rule of PATH_RULES) {
    const match = text.match(rule.pattern);
    if (match) {
      return {
        code: rule.code,
        params: { target: target || match[1] || "", detail: text },
      };
    }
  }

  if (capability === "unknown") {
    for (const rule of UNKNOWN_RULES) {
      if (rule.pattern.test(text)) {
        return {
          code: rule.code,
          params: { target: targetOf(text, target), detail: text },
        };
      }
    }
  }

  if (capability === "secrets.read") {
    return {
      code: "secrets.read",
      params: { target: targetOf(text, target), detail: text },
    };
  }

  if (capability === "outside.workspace") {
    return {
      code: "outside.workspace",
      params: { target: targetOf(text, target), detail: text },
    };
  }

  const params: ReasonParams = { detail: text };
  const resolvedTarget = targetOf(text, target);
  if (resolvedTarget) params.target = resolvedTarget;
  return {
    code: CAPABILITY_CODE[capability] || "unknown",
    params,
  };
}

export function reasonCodeForCapability(capability: Capability): ReasonCode {
  return CAPABILITY_CODE[capability] || "unknown";
}
