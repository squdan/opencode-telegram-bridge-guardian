/*
 * Tipos de formularios y preguntas interactivas de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export type FormOption = {
  value: string;
  label: string;
  description?: string;
};

export type FormField = {
  key: string;
  title?: string;
  description?: string;
  required?: boolean;
  hidden?: boolean;
  when?: Array<{ key: string; op: "eq" | "neq"; value: string | number | boolean }>;
  type: "string" | "number" | "integer" | "boolean" | "multiselect" | "external" | "unknown";
  format?: string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  placeholder?: string;
  default?: string | number | boolean | string[];
  options?: FormOption[];
  custom?: boolean;
  url?: string;
  minItems?: number;
  maxItems?: number;
};

export type FormInfo = {
  id: string;
  sessionID: string;
  title: string;
  metadata?: Record<string, unknown>;
  fields: FormField[];
};

export type FormAnswerValue = string | number | boolean | string[];

export type PendingFormInteraction = {
  token: string;
  formID: string;
  sessionID: string;
  title: string;
  fields: FormField[];
  answers: Record<string, FormAnswerValue>;
  answeredFields: Set<string>;
  unsupported: boolean;
  createdAt: number;
  updatedAt: number;
  awaitingFieldKey: string;
  submitted: boolean;
  submitPrompted: boolean;
  // Recordatorio único para formularios estancados.
  reminded?: boolean;
  renderedFieldKeys: Set<string>;
};
