/*
 * Clasificación explícita de eventos para el orquestador.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Un tipo de evento debe ser actividad, trabajo activo o pasivo. La prueba de
 * arquitectura falla si un handler nuevo no aparece en ninguna lista.
 */
export const ACTIVITY_EVENT_TYPES = new Set([
  "session.execution.started",
  "session.step.started",
  "session.step.first-token",
  "session.step.streamed",
  "session.step.ended",
  "session.step.failed",
  "session.text.started",
  "session.text.delta",
  "session.text.ended",
  "session.tool.called",
  "session.tool.progress",
  "session.tool.success",
  "session.tool.failed",
  "session.tool.input.started",
  "session.tool.input.delta",
  "session.tool.input.ended",
  "session.retry.scheduled",
  "session.compaction.started",
  "session.compaction.delta",
  "session.compaction.ended",
  "session.compaction.failed",
  "session.inbox.enqueued",
  "session.inbox.delivered",
  "session.inbox.cancelled",
  "session.shell.started",
  "session.shell.ended",
  "permission.asked",
  "permission.v2.asked",
  "permission.replied",
  "permission.v2.replied",
  "form.created",
  "form.replied",
  "form.cancelled",
  "question.asked",
  "question.v2.asked",
  "question.replied",
  "question.rejected",
  "question.v2.replied",
  "question.v2.rejected",
  "session.status",
  "session.idle",
]);

export const ACTIVE_WORK_EVENT_TYPES = new Set([
  "session.step.started",
  "session.step.first-token",
  "session.step.streamed",
  "session.step.ended",
  "session.step.failed",
  "session.text.started",
  "session.text.delta",
  "session.text.ended",
  "session.tool.called",
  "session.tool.progress",
  "session.tool.success",
  "session.tool.failed",
  "session.tool.input.started",
  "session.tool.input.delta",
  "session.tool.input.ended",
  "session.retry.scheduled",
  "session.compaction.started",
  "session.compaction.delta",
  "session.compaction.ended",
  "session.compaction.failed",
  "session.inbox.enqueued",
  "session.inbox.delivered",
]);

/** Eventos que actualizan estado pero no reinician la ventana de actividad. */
export const PASSIVE_EVENT_TYPES = new Set([
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.created",
  "session.viewed",
  "session.renamed",
  "session.deleted",
  "session.forked",
  "session.moved",
  "session.model.selected",
  "session.agent.selected",
  "vcs.branch.updated",
  "session.usage.updated",
  "session.usage.recorded",
]);

export function isClassifiedEvent(type: string): boolean {
  return (
    ACTIVITY_EVENT_TYPES.has(type) ||
    ACTIVE_WORK_EVENT_TYPES.has(type) ||
    PASSIVE_EVENT_TYPES.has(type)
  );
}

/** Claves de evento normalizado que cuentan como actividad. */
export const RUNTIME_ACTIVITY_KEYS = new Set([
  "run.started",
  "step.started",
  "step.finished",
  "step.failed",
  "text",
  "tool.called",
  "tool.input",
  "tool.succeeded",
  "tool.failed",
  "retry",
  "compaction",
  "inbox",
  "shell",
  "permission.asked",
  "permission.replied",
  "form.created",
  "form.closed",
  "activity",
]);

export const RUNTIME_ACTIVE_KEYS = new Set([
  "step.started",
  "step.finished",
  "step.failed",
  "text",
  "tool.called",
  "tool.input",
  "tool.succeeded",
  "tool.failed",
  "retry",
  "compaction",
  "inbox",
]);
