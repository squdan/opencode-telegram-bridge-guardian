/*
 * Normalización de eventos de OpenCode al contrato común.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El dominio puede consumir `RuntimeEvent` sin conocer los nombres nativos.
 * Lo que no se reconoce se emite como `unknown`, nunca se descarta.
 */
import type { RuntimeEvent, RuntimeEventBody } from "../../contracts/runtime";
import { normalizeFormInfo } from "../forms/normalize";
import { agentLabel, modelLabel } from "../labels";
import { asObject, firstNumber, firstString } from "../../shared/text";

function permissionRequest(data: unknown, sessionID: string) {
  const outer = asObject(data);
  const request = asObject(outer.permission ?? outer.request ?? outer);
  const requestID = firstString(request.requestID, request.id, outer.requestID, outer.id);
  if (!requestID) return null;
  const action = firstString(request.action, request.type, outer.action, "permiso");
  const requestResources = request.resources;
  const resources = Array.isArray(requestResources)
    ? requestResources.filter((item: unknown): item is string => typeof item === "string")
    : [];
  const source = asObject(request.source ?? outer.source);
  const requestMetadata = asObject(request.metadata);
  const requestInput = asObject(request.input);
  return {
    requestID,
    sessionID,
    action,
    resources,
    command:
      firstString(
        request.command,
        requestMetadata.command,
        requestInput.command,
        outer.command,
      ) || undefined,
    patterns: Array.isArray(request.patterns)
      ? request.patterns.filter((item: unknown): item is string => typeof item === "string")
      : undefined,
    summary: firstString(request.summary, request.message, action),
    createdAt:
      firstNumber(request.createdAt, request.time, outer.createdAt) ?? Date.now(),
    sourceMessageID: firstString(source.messageID, source.messageId) || undefined,
    permission: firstString(request.permission) || undefined,
    tool: firstString(request.tool) || undefined,
    type: firstString(request.type) || undefined,
    pattern: firstString(request.pattern, outer.pattern) || undefined,
    cwd:
      firstString(
        request.cwd,
        request.workdir,
        request.directory,
        request.root,
        request.workspace,
        requestMetadata.cwd,
        requestMetadata.workdir,
        requestMetadata.directory,
        requestInput.cwd,
        requestInput.workdir,
        requestInput.directory,
        outer.cwd,
        outer.workdir,
        outer.directory,
      ) || undefined,
    workdir:
      firstString(request.workdir, request.directory, outer.workdir, outer.directory) ||
      undefined,
    source: {
      id: firstString(source.id, source.toolCallID, source.toolCallId) || undefined,
      messageID: firstString(source.messageID, source.messageId) || undefined,
    },
    metadata: Object.keys(requestMetadata).length ? requestMetadata : undefined,
    input: Object.keys(requestInput).length ? requestInput : undefined,
    save: request.save,
    title: firstString(request.title, outer.title) || undefined,
    description: firstString(request.description, outer.description) || undefined,
    message: firstString(request.message, outer.message) || undefined,
  };
}

function normalizeBody(
  rawType: string,
  data: unknown,
  sessionID: string,
): RuntimeEventBody {
  const payload = asObject(data);
  switch (rawType) {
    case "session.execution.started":
      return {
        type: "run.started",
        sessionID,
        rootSessionID: firstString(payload?.rootSessionID, payload?.parentID, sessionID),
        requestText: firstString(payload?.requestText, payload?.text) || undefined,
        agent: agentLabel(payload?.agent) || firstString(payload?.agentName) || undefined,
        model: modelLabel(payload?.model) || firstString(payload?.modelName) || undefined,
      };
    case "session.execution.succeeded":
      return {
        type: "run.finished",
        sessionID,
        outcome: "succeeded",
        text: firstString(payload?.text) || undefined,
      };
    case "session.execution.failed":
      return {
        type: "run.finished",
        sessionID,
        outcome: "failed",
        text: firstString(payload?.error?.message, payload?.message) || undefined,
      };
    case "session.execution.interrupted":
      return {
        type: "run.finished",
        sessionID,
        outcome: "interrupted",
        reason: firstString(payload?.reason) || undefined,
      };
    case "session.step.started":
    case "session.step.ended":
    case "session.step.failed": {
      const phase = rawType.endsWith("started")
        ? "started"
        : rawType.endsWith("failed")
          ? "failed"
          : "finished";
      return {
        type: "step",
        sessionID,
        phase,
        name: firstString(payload?.name) || undefined,
        model: modelLabel(payload?.model) || firstString(payload?.modelName) || undefined,
        agent: agentLabel(payload?.agent) || firstString(payload?.agentName) || undefined,
        error:
          firstString(payload?.error?.message, payload?.error?.data?.message, payload?.message) ||
          undefined,
      };
    }
    case "session.text.started":
    case "session.text.delta":
    case "session.text.ended": {
      const phase = rawType.endsWith("started")
        ? "started"
        : rawType.endsWith("ended")
          ? "ended"
          : "delta";
      return {
        type: "text",
        sessionID,
        phase,
        text:
          firstString(payload?.delta, payload?.textDelta, payload?.text, payload?.content) ||
          undefined,
      };
    }
    case "session.tool.called":
    case "session.tool.success":
    case "session.tool.failed": {
      const phase = rawType.endsWith("called")
        ? "called"
        : rawType.endsWith("success")
          ? "succeeded"
          : "failed";
      return {
        type: "tool",
        sessionID,
        phase,
        name: firstString(payload?.name, payload?.tool) || undefined,
        callID: firstString(
          payload?.callID,
          payload?.callId,
          payload?.toolCallID,
          payload?.toolCallId,
          payload?.id,
        ) || undefined,
        input: payload?.input,
        error:
          firstString(payload?.error?.message, payload?.error?.data?.message, payload?.message) ||
          undefined,
      };
    }
    case "session.tool.input.started":
    case "session.tool.input.delta":
    case "session.tool.input.ended": {
      const inputPhase = rawType.endsWith("started")
        ? "started"
        : rawType.endsWith("delta")
          ? "delta"
          : "ended";
      return {
        type: "tool",
        sessionID,
        phase: "input",
        name: firstString(payload?.name, payload?.tool, payload?.toolName) || undefined,
        callID: firstString(
          payload?.id,
          payload?.toolCallID,
          payload?.toolCallId,
          payload?.callID,
          payload?.callId,
        ) || undefined,
        inputPhase,
        inputDelta: firstString(payload?.delta, payload?.inputDelta) || undefined,
        inputText: firstString(payload?.text) || undefined,
        input: payload?.input,
      };
    }
    case "permission.asked":
    case "permission.v2.asked": {
      const request = permissionRequest(payload, sessionID);
      if (request) return { type: "permission.requested", request };
      return { type: "unknown", rawType, payload };
    }
    case "permission.replied":
    case "permission.v2.replied":
      return {
        type: "permission.resolved",
        requestID: firstString(payload?.requestID, payload?.id),
        sessionID,
      };
    case "form.created":
    case "question.asked":
    case "question.v2.asked": {
      const raw = payload?.form ?? payload?.question ?? payload;
      const formID = firstString(payload?.formID, payload?.form?.id, payload?.id);
      const title = firstString(payload?.form?.title, payload?.title, payload?.question, "Formulario");
      const normalized = normalizeFormInfo(raw, formID, sessionID, title);
      return {
        type: "form.requested",
        form: {
          formID: normalized.id,
          sessionID,
          title: normalized.title,
          fields: normalized.fields,
          metadata: normalized.metadata,
        },
      };
    }
    case "form.replied":
    case "form.cancelled":
    case "question.replied":
    case "question.rejected":
    case "question.v2.replied":
    case "question.v2.rejected":
      return {
        type: "form.resolved",
        formID: firstString(payload?.formID, payload?.form?.id, payload?.id),
        sessionID,
        outcome: rawType.endsWith("cancelled")
          ? "cancelled"
          : rawType.endsWith("rejected")
            ? "rejected"
            : "replied",
      };
    case "session.model.selected": {
      const previous = modelLabel(payload?.previous) || firstString(payload?.previousModel);
      return {
        type: "model.changed",
        sessionID,
        model: modelLabel(payload?.model) || firstString(payload?.name),
        ...(previous ? { previous } : {}),
      };
    }
    case "session.agent.selected":
      return {
        type: "agent.changed",
        sessionID,
        from: agentLabel(payload?.from) || undefined,
        to: agentLabel(payload?.agent) || firstString(payload?.name, "desconocido"),
      };
    case "session.shell.started":
    case "session.shell.ended": {
      const shell = asObject(payload?.shell);
      return {
        type: "shell",
        sessionID,
        phase: rawType.endsWith("started") ? "started" : "ended",
        command:
          firstString(shell?.command, shell?.cmd, shell?.executable, payload?.command) || undefined,
        shellID: firstString(shell?.id, payload?.id, payload?.shellID) || undefined,
        cwd: firstString(shell?.cwd, shell?.directory) || undefined,
        exitCode:
          firstNumber(shell?.exit, shell?.exitCode, payload?.exit, payload?.exitCode) ?? undefined,
        signal: firstString(shell?.signal) || undefined,
        status: firstString(shell?.status) || undefined,
      };
    }
    case "session.inbox.enqueued":
    case "session.inbox.delivered":
    case "session.inbox.cancelled": {
      const phase = rawType.endsWith("enqueued")
        ? "enqueued"
        : rawType.endsWith("delivered")
          ? "delivered"
          : "cancelled";
      const item = asObject(payload?.item);
      const itemPayload = asObject(item?.payload);
      return {
        type: "inbox",
        sessionID,
        phase,
        text: firstString(itemPayload?.text, payload?.text) || undefined,
        inboxID: firstString(payload?.inboxID, payload?.id) || undefined,
        messageType: firstString(item?.type, payload?.type) || undefined,
        userText:
          firstString(item?.type) === "user"
            ? firstString(itemPayload?.text) || undefined
            : undefined,
      };
    }
    case "session.usage.updated":
    case "session.usage.recorded":
      return {
        type: "usage.updated",
        sessionID,
        inputTokens: firstNumber(payload?.inputTokens, payload?.input) ?? undefined,
        outputTokens: firstNumber(payload?.outputTokens, payload?.output) ?? undefined,
        cost: firstNumber(payload?.totalCost, payload?.cost) ?? undefined,
      };
    case "session.created":
    case "session.viewed":
    case "session.renamed":
    case "session.moved":
    case "session.forked": {
      const change = rawType.endsWith("created")
        ? "created"
        : rawType.endsWith("viewed")
          ? "viewed"
          : rawType.endsWith("renamed")
            ? "renamed"
            : rawType.endsWith("forked")
              ? "forked"
              : "moved";
      return {
        type: "session.updated",
        change,
        session: {
          sessionID,
          title: firstString(payload?.title, payload?.slug, sessionID),
          directory: firstString(payload?.location?.directory, payload?.directory) || undefined,
          parentID: firstString(payload?.parentID, payload?.session?.parentID) || undefined,
          forkOf:
            firstString(payload?.fork?.sessionID, payload?.fork?.sessionId, payload?.forkOf) ||
            undefined,
          subpath: firstString(payload?.subpath) || undefined,
          model: modelLabel(payload?.model) || firstString(payload?.modelName) || undefined,
          agent: agentLabel(payload?.agent) || firstString(payload?.agentName) || undefined,
          busyAt: firstNumber(payload?.time?.busy) ?? undefined,
          idleAt: firstNumber(payload?.time?.idle) ?? undefined,
          outcome: firstString(payload?.outcome) || undefined,
        },
        subpath: firstString(payload?.subpath) || undefined,
      };
    }
    case "session.status":
    case "session.idle":
      return {
        type: "activity",
        sessionID,
        status: rawType === "session.idle"
          ? "idle"
          : firstString(payload?.status?.type, payload?.status) || "status",
        idle: rawType === "session.idle",
      };
    case "vcs.branch.updated":
      return {
        type: "vcs.changed",
        sessionID: sessionID || undefined,
        branch: firstString(payload?.branch, payload?.name) || undefined,
        directory: firstString(payload?.location?.directory, payload?.directory) || undefined,
      };
    case "session.deleted":
      return { type: "session.deleted", sessionID };
    case "session.retry.scheduled":
      return {
        type: "retry",
        sessionID,
        delayMs: firstNumber(payload?.delayMs, payload?.delay) ?? undefined,
        attempt: firstNumber(payload?.attempt) ?? undefined,
        error:
          firstString(payload?.error?.message, payload?.error?.data?.message, payload?.message) ||
          undefined,
      };
    case "session.compaction.started":
    case "session.compaction.ended":
    case "session.compaction.failed": {
      const phase = rawType.endsWith("started")
        ? "started"
        : rawType.endsWith("failed")
          ? "failed"
          : "ended";
      return {
        type: "compaction",
        sessionID,
        phase,
        error:
          firstString(payload?.error?.message, payload?.error?.data?.message, payload?.message) ||
          undefined,
      };
    }
    default:
      return { type: "unknown", rawType, payload };
  }
}

/**
 * Normaliza un evento nativo al contrato. El payload original no se conserva:
 * cada adaptador debe extraer los campos que el dominio necesita.
 */
export function normalizeOpenCodeEvent(
  rawType: string,
  data: unknown,
  sessionID: string,
): RuntimeEvent {
  const payload = asObject(data);
  const body = normalizeBody(rawType, data, sessionID);
  const createdAt = firstNumber(payload?.created, payload?.time);
  return createdAt !== null ? { ...body, createdAt } : body;
}
