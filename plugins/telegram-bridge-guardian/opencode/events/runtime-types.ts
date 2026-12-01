/*
 * Clave de despacho de eventos normalizados.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Varios eventos nativos comparten un tipo normalizado (por ejemplo, todos los
 * pasos son `step`). La clave añade la fase o el cambio para no perder el
 * handler específico.
 */
import type { RuntimeEvent } from "../../contracts/runtime";

export function runtimeKeyOfEvent(event: RuntimeEvent): string {
  switch (event.type) {
    case "run.finished":
      return `run.${event.outcome}`;
    case "step":
      return `step.${event.phase}`;
    case "tool":
      return event.phase === "input" ? "tool.input" : `tool.${event.phase}`;
    case "permission.requested":
      return "permission.asked";
    case "permission.resolved":
      return "permission.replied";
    case "form.requested":
      return "form.created";
    case "form.resolved":
      return "form.closed";
    case "session.updated":
      return `session.${event.change}`;
    case "model.changed":
      return "model";
    case "agent.changed":
      return "agent";
    case "vcs.changed":
      return "vcs";
    case "activity":
      return "session.activity";
    case "compaction":
      return `compaction.${event.phase}`;
    default:
      return event.type;
  }
}
