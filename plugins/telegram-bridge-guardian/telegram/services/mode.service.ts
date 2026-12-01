/*
 * Cambio de modo plan/build compartido por /mode y sus botones.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { hasCapability } from "../../opencode/capabilities";
import { redactSecrets } from "../../shared/redaction";
import { sleep, withTimeout } from "../../shared/time";
import type { TelegramCommandServices } from "../../kernel/plugin-services";
import type { TelegramReplyMarkup } from "../types";
import { actionData } from "../presentation/actions";

export type ModeSwitchAgent = { id: string; name: string };

export function buildModeKeyboard(
  services: Pick<TelegramCommandServices, "formatter">,
  current: string,
  agents: ModeSwitchAgent[],
): TelegramReplyMarkup {
  const ids = (agents.length ? agents.map((agent) => agent.id) : ["plan", "build"])
    .filter((id) => id === "plan" || id === "build")
    .slice(0, 2) as Array<"plan" | "build">;
  return {
    inline_keyboard: [
      ids.map((id) => ({
        text: `${current.toLowerCase() === id ? "✅" : "🧭"} ${
          services.formatter.displayAgent(id) || id
        }`,
        callback_data: actionData.mode(id),
      })),
    ],
  };
}

export type ModeSwitchResult =
  | { kind: "no_session" }
  | {
      kind: "current";
      sessionID: string;
      current: string;
      currentLabel: string;
      available: string;
      agents: ModeSwitchAgent[];
    }
  | { kind: "invalid"; requested: string; available: string; agents: ModeSwitchAgent[] }
  | { kind: "same"; sessionID: string; mode: string }
  | { kind: "busy"; reasons: string[] }
  | { kind: "unavailable" }
  | { kind: "failed"; mode: string; error: string }
  | {
      kind: "confirmed";
      sessionID: string;
      previous: string;
      previousLabel: string;
      mode: string;
      modeLabel: string;
    }
  | { kind: "unconfirmed"; mode: string; modeLabel: string };

export async function requestModeSwitch(
  services: TelegramCommandServices,
  sessionID: string,
  requestedRaw: string,
): Promise<ModeSwitchResult> {
  if (!sessionID) return { kind: "no_session" };

  const state = services.getOrCreateSessionState(sessionID);
  await services.sessionTree.refreshSessionInfo(sessionID, true, true);
  const current = state.agentName;
  const directory = state.directory || services.workspaceRoot;
  const agents = (await services.sessionTree.loadAgentCatalog(directory))
    .filter(
      (agent: { hidden: boolean; id: string }) =>
        !agent.hidden && (agent.id === "plan" || agent.id === "build"),
    )
    .map((agent: { id: string; name: string }) => ({ id: agent.id, name: agent.name }));
  const available = agents.length
    ? agents.map((agent) => `${agent.id} (${agent.name})`).join(", ")
    : "plan, build";
  const requested = requestedRaw.trim().toLowerCase();

  if (!requested) {
    return {
      kind: "current",
      sessionID,
      current,
      currentLabel: services.formatter.displayAgent(current),
      available,
      agents,
    };
  }

  const target = await services.sessionTree.resolveModeAgent(requested, directory);
  if (!target) return { kind: "invalid", requested, available, agents };
  if (current && current.toLowerCase() === target.id.toLowerCase()) {
    return { kind: "same", sessionID, mode: services.formatter.displayAgent(target.id) };
  }

  const rootID = await services.sessionTree.findTopRootSessionID(sessionID);
  await services.sessionTree.loadSessionTree(rootID, true);
  const busyReasons = await services.sessionTree.collectTreeBusyReasons(
    services.sessionTree.collectTreeSessionIDs(rootID),
  );
  if (busyReasons.length > 0) return { kind: "busy", reasons: busyReasons };

  if (!hasCapability(services, "session.switchAgent")) {
    return { kind: "unavailable" };
  }

  for (const [expectedID, expected] of services.expectedAgentChangesBySessionID) {
    if (expected.expiresAt < Date.now())
      services.expectedAgentChangesBySessionID.delete(expectedID);
  }
  const previous = current;
  const expected = {
    agent: target.id,
    expiresAt: Date.now() + 30000,
    confirmed: false,
    commandResponded: false,
    notified: false,
  };
  services.expectedAgentChangesBySessionID.set(sessionID, expected);

  try {
    await withTimeout(
      services.ctx.session.switchAgent({ sessionID, agent: target.id }),
      10000,
      "session.switchAgent",
    );
  } catch (error) {
    services.expectedAgentChangesBySessionID.delete(sessionID);
    return {
      kind: "failed",
      mode: services.formatter.displayAgent(target.id),
      error: redactSecrets(String(error)),
    };
  }

  state.lastAgentChange = {
    from: previous || "",
    to: target.id,
    at: Date.now(),
  };

  const deadline = Date.now() + 2000;
  while (!expected.confirmed && Date.now() < deadline) {
    await sleep(200);
    const refreshed = await services.sessionTree.refreshSessionInfo(sessionID, true, true);
    if (refreshed?.agentName && refreshed.agentName.toLowerCase() === target.id.toLowerCase()) {
      expected.confirmed = true;
    }
  }
  expected.commandResponded = true;
  if (expected.confirmed) {
    state.agentName = target.id;
    expected.notified = true;
    return {
      kind: "confirmed",
      sessionID,
      previous,
      previousLabel: services.formatter.displayAgent(previous),
      mode: target.id,
      modeLabel: services.formatter.displayAgent(target.id),
    };
  }
  return {
    kind: "unconfirmed",
    mode: target.id,
    modeLabel: services.formatter.displayAgent(target.id),
  };
}
