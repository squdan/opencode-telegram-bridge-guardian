/*
 * Formato de los patrones de permisos que OpenCode propone guardar.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { CONFIG } from "../../shared/config";
import { t } from "../../shared/i18n/index";
import { redactSecrets } from "../../shared/redaction";
import { truncateText } from "../../shared/text";

/**
 * Un patrón como `*`, `bash:*`, `src/**` o `npm test *` concedería «Siempre» a
 * prácticamente cualquier cosa. Se detecta para explicar por qué no se ofrece
 * el botón, sin presentarlo como una regla usable.
 */
function isBroadSavePattern(value: string): boolean {
  const pattern = value.trim().toLowerCase();
  if (!pattern) return true;
  if (/^\*+$/.test(pattern)) return true;
  if (/^\*+:\*+$/.test(pattern)) return true;
  if (/^[a-z0-9_-]+:\*+$/i.test(pattern)) return true;
  if (/\*\*/.test(pattern)) return true;
  if (/(^|[/:])\*($|[/:])/.test(pattern)) return true;
  if (/\s\*+($|\s)/.test(pattern)) return true;
  return false;
}

export type PermissionSavePatterns = {
  text: string;
  safeForAlways: boolean;
  hasExplicitPatterns: boolean;
  patterns: string[];
  broadPatterns: string[];
  // Motivo legible cuando «Siempre» no está disponible. Vacío si sí lo está.
  unavailableReason: string;
};

function unavailable(
  reason: string,
  options: {
    hasExplicitPatterns?: boolean;
    patterns?: string[];
    broadPatterns?: string[];
    includeText?: boolean;
  } = {},
): PermissionSavePatterns {
  const patterns = options.patterns || [];
  const broadPatterns = options.broadPatterns || [];
  return {
    text:
      options.includeText === false
        ? ""
        : t("permission.patterns.unavailable", { reason }),
    safeForAlways: false,
    hasExplicitPatterns: options.hasExplicitPatterns ?? false,
    patterns,
    broadPatterns,
    unavailableReason: reason,
  };
}

/**
 * Formatea los patrones que OpenCode propone guardar al elegir «Siempre».
 * Solo se muestran como regla usable cuando son explícitos, completos y no
 * amplios. Si no lo son, se explica el motivo concreto y se citan los patrones
 * problemáticos, sin afirmar que OpenCode no propuso nada.
 */
export function formatPermissionSavePatterns(value: unknown): PermissionSavePatterns {
  if (value === undefined || value === null) {
    return unavailable(t("permission.patterns.none_proposed"), {
      includeText: false,
    });
  }
  if (!Array.isArray(value)) {
    return unavailable(t("permission.patterns.invalid_list"));
  }

  const nonStringCount = value.filter((item) => typeof item !== "string").length;
  const seenCandidates = new Set<string>();
  const candidates = value
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim())
    .filter((item) => {
      if (seenCandidates.has(item)) return false;
      seenCandidates.add(item);
      return true;
    });
  if (candidates.length === 0) {
    return unavailable(
      nonStringCount > 0
        ? t("permission.patterns.non_text")
        : t("permission.patterns.none_concrete"),
    );
  }

  const patterns: string[] = [];
  const broadPatterns: string[] = [];
  const seenPatterns = new Set<string>();
  let redactedCount = 0;
  let individuallyTruncated = false;
  for (const item of candidates) {
    // Aplicamos aquí la misma redacción completa que se ejecutará al enviar el
    // mensaje. Así, el segundo paso no puede ocultar cambios no contabilizados.
    const cleaned = redactSecrets(item);
    if (!cleaned || seenPatterns.has(cleaned)) continue;
    seenPatterns.add(cleaned);
    if (cleaned !== item) redactedCount += 1;
    if (isBroadSavePattern(cleaned)) broadPatterns.push(cleaned);
    if (cleaned.length > CONFIG.PERMISSION_SAVE_PATTERN_MAX_CHARS) individuallyTruncated = true;
    patterns.push(truncateText(cleaned, CONFIG.PERMISSION_SAVE_PATTERN_MAX_CHARS));
    if (patterns.length >= CONFIG.PERMISSION_SAVE_PATTERNS_MAX) break;
  }
  if (patterns.length === 0) {
    return unavailable(
      t("permission.patterns.none_safe"),
      { hasExplicitPatterns: true },
    );
  }

  const joined = patterns.join("\n");
  const body = truncateText(joined, CONFIG.PERMISSION_SAVE_PATTERNS_TOTAL_MAX_CHARS);
  const omitted = candidates.length - patterns.length;
  const reasons: string[] = [];
  if (omitted > 0) {
    reasons.push(
      t("permission.patterns.omitted", {
        visible: patterns.length,
        total: candidates.length,
      }),
    );
  }
  if (individuallyTruncated) {
    reasons.push(
      t("permission.patterns.truncated_one", {
        max: CONFIG.PERMISSION_SAVE_PATTERN_MAX_CHARS,
      }),
    );
  }
  if (joined.length > CONFIG.PERMISSION_SAVE_PATTERNS_TOTAL_MAX_CHARS) {
    reasons.push(t("permission.patterns.truncated_set"));
  }
  if (redactedCount > 0) {
    reasons.push(t("permission.patterns.redacted"));
  }
  if (broadPatterns.length > 0) {
    reasons.push(
      t("permission.patterns.broad", {
        patterns: broadPatterns.map((pattern) => `\`${pattern}\``).join(", "),
      }),
    );
  }
  if (nonStringCount > 0) {
    reasons.push(t("permission.patterns.non_text_hidden"));
  }

  if (reasons.length > 0) {
    const reason = reasons.join(" ");
    return {
      text: t("permission.patterns.unavailable", { reason }),
      safeForAlways: false,
      hasExplicitPatterns: true,
      patterns,
      broadPatterns,
      unavailableReason: reason,
    };
  }

  return {
    text: t("permission.patterns.available", { body }),
    safeForAlways: true,
    hasExplicitPatterns: true,
    patterns,
    broadPatterns,
    unavailableReason: "",
  };
}
