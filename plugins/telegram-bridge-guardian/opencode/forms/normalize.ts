/*
 * Normalización de formularios y preguntas interactivas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Convierte el payload nativo al contrato `FormInfo` sin depender de Telegram
 * ni del transporte. Lo no representable se marca como `unknown`.
 */
import { asObject, firstString } from "../../shared/text";
import type { FormInfo } from "./types";

export function normalizeFormInfo(
  rawValue: unknown,
  formID: string,
  sessionID: string,
  formTitle: string,
): FormInfo {
  const raw = asObject(rawValue);
  const rawFields = Array.isArray(raw?.fields)
    ? raw.fields
    : Array.isArray(raw?.questions)
      ? raw.questions
      : [];

  const fields = rawFields.map((fieldValue: unknown, index: number) => {
    const field = asObject(fieldValue);
    const rawType = firstString(field?.type).toLowerCase();
    const type =
      rawType === "multiselect" || rawType === "multiple" || rawType === "multiple_choice"
        ? "multiselect"
        : rawType === "boolean" || rawType === "confirm"
          ? "boolean"
          : rawType === "number"
            ? "number"
            : rawType === "integer"
              ? "integer"
              : rawType === "external"
                ? "external"
                : rawType === "string" || rawType === ""
                  ? "string"
                  : "unknown";

    const options = Array.isArray(field?.options)
      ? field.options
          .map((optionValue: unknown) => {
            const option = asObject(optionValue);
            const value = firstString(option?.value, option?.label, option?.text);
            return value
              ? { value, label: firstString(option?.label, option?.text, value) }
              : null;
          })
          .filter((option): option is { value: string; label: string } => option !== null)
      : undefined;

    return {
      ...field,
      key: firstString(field?.key, field?.name, field?.id) || `field_${index + 1}`,
      title: firstString(field?.title, field?.label, field?.question, field?.name),
      type,
      options,
      custom:
        field?.custom ??
        field?.freeform ??
        (field?.allowCustom === true || field?.allow_custom === true),
    };
  });

  return {
    // Un ID vacío hace que registerForm derive a OpenCode en lugar de enviar
    // una respuesta a un identificador inventado.
    id: formID,
    sessionID,
    title: formTitle,
    metadata:
      raw?.metadata && typeof raw.metadata === "object"
        ? (raw.metadata as Record<string, unknown>)
        : undefined,
    fields,
  } as FormInfo;
}
