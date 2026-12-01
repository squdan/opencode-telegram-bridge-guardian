/*
 * Registro de handlers de eventos de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { AgentSelectedEvent } from "./agent-selected.event";
import { CompactionFailedEvent } from "./compaction-failed.event";
import { ExecutionFailedEvent } from "./execution-failed.event";
import { ExecutionInterruptedEvent } from "./execution-interrupted.event";
import { ExecutionStartedEvent } from "./execution-started.event";
import { ExecutionSucceededEvent } from "./execution-succeeded.event";
import { FormClosedEvent } from "./form-closed.event";
import { FormCreatedEvent } from "./form-created.event";
import { ModelSelectedEvent } from "./model-selected.event";
import { PermissionAskedEvent } from "./permission-asked.event";
import { PermissionRepliedEvent } from "./permission-replied.event";
import { RetryScheduledEvent } from "./retry-scheduled.event";
import { SessionCreatedOrViewedEvent } from "./session-created-or-viewed.event";
import { SessionDeletedEvent } from "./session-deleted.event";
import { SessionForkedEvent } from "./session-forked.event";
import { SessionActivityEvent } from "./session-activity.event";
import { SessionInboxChangedEvent } from "./session-inbox-changed.event";
import { SessionTextEvent } from "./session-text.event";
import { SessionMovedEvent } from "./session-moved.event";
import { SessionRenamedEvent } from "./session-renamed.event";
import { SessionShellEvent } from "./session-shell.event";
import { StepFailedEvent } from "./step-failed.event";
import { StepStartedEvent } from "./step-started.event";
import { ToolCalledEvent } from "./tool-called.event";
import { ToolFailedEvent } from "./tool-failed.event";
import { ToolInputEvent } from "./tool-input.event";
import { ToolSuccessEvent } from "./tool-success.event";
import { UsageUpdatedEvent } from "./usage-updated.event";
import { VcsBranchUpdatedEvent } from "./vcs-branch-updated.event";

export function createOpenCodeEventHandlers(services: PluginServices) {
  return [
    new AgentSelectedEvent(services),
    new CompactionFailedEvent(services),
    new ExecutionFailedEvent(services),
    new ExecutionInterruptedEvent(services),
    new ExecutionStartedEvent(services),
    new ExecutionSucceededEvent(services),
    new FormClosedEvent(services),
    new FormCreatedEvent(services),
    new ModelSelectedEvent(services),
    new PermissionAskedEvent(services),
    new PermissionRepliedEvent(services),
    new RetryScheduledEvent(services),
    new SessionCreatedOrViewedEvent(services),
    new SessionDeletedEvent(services),
    new SessionForkedEvent(services),
    new SessionActivityEvent(services),
    new SessionInboxChangedEvent(services),
    new SessionTextEvent(services),
    new SessionMovedEvent(services),
    new SessionRenamedEvent(services),
    new SessionShellEvent(services),
    new StepFailedEvent(services),
    new StepStartedEvent(services),
    new ToolCalledEvent(services),
    new ToolFailedEvent(services),
    new ToolInputEvent(services),
    new ToolSuccessEvent(services),
    new UsageUpdatedEvent(services),
    new VcsBranchUpdatedEvent(services),
  ];
}
