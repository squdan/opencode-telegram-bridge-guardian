/*
 * Etiquetas legibles de modelo y agente de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { asObject, firstString } from "../shared/text";

export function modelLabel(value: any): string {
  if (typeof value === "string") return value.trim();
  const model = asObject(value);
  const id = firstString(model.modelID, model.id, model.name, model.model);
  const provider = firstString(model.providerID, model.providerId, model.provider);
  const variant = firstString(model.variant);
  const base = id && provider ? `${provider}/${id}` : id;
  return base && variant ? `${base}#${variant}` : base;
}

export function agentLabel(value: any): string {
  if (typeof value === "string") return value.trim();
  const agent = asObject(value);
  return firstString(agent.name, agent.id, agent.mode, agent.agent);
}

export function humanAgentLabel(value: string): string {
  const id = value.trim();
  if (!id) return "";
  if (/^plan$/i.test(id)) return "Plan";
  if (/^build$/i.test(id)) return "Build";
  if (/^general$/i.test(id)) return "General";
  if (/^explore$/i.test(id)) return "Explore";
  return id;
}
