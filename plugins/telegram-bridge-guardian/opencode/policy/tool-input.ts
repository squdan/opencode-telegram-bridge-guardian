/*
 * Filtrado de inputs de herramientas para las tarjetas de permisos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { CONFIG } from "../../shared/config";
import { asObject, truncateText } from "../../shared/text";

const SAFE_TOOL_INPUT_FIELDS = [
  "command",
  "cmd",
  "path",
  "filePath",
  "filepath",
  "url",
  "uri",
  "pattern",
  "query",
  "cwd",
  "workdir",
] as const;

export function safeToolInput(value: unknown): Record<string, string> {
  const source = asObject(value);
  const result: Record<string, string> = {};
  for (const key of SAFE_TOOL_INPUT_FIELDS) {
    const raw = source[key];
    if (typeof raw === "string" && raw.trim()) {
      result[key] = truncateText(raw.trim(), CONFIG.TOOL_INPUT_FIELD_MAX_CHARS);
    }
  }
  return result;
}
