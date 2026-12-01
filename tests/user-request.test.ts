/*
 * Pruebas de resolución de la solicitud original para el análisis LLM.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  resolvePreviousTurnContext,
  resolveUserRequestText,
} from "../plugins/telegram-bridge-guardian/opencode/services/user-request.service.ts";
import { shouldIncludePlanContextForRun } from "../plugins/telegram-bridge-guardian/opencode/state.ts";

function sessionState(sessionID: string, overrides: Record<string, any> = {}): any {
  return {
    sessionID,
    parentID: "",
    runRequestText: "",
    runRequestAt: 0,
    lastUserRequestText: "",
    lastUserRequestAt: 0,
    pendingUserRequestByInboxID: new Map(),
    ...overrides,
  };
}

function makeServices(
  sessions: any[],
  latestUserMessageText: (sessionID: string, notBefore: number) => Promise<string>,
): any {
  return {
    sessionStatesByID: new Map(sessions.map((session) => [session.sessionID, session])),
    formInteractions: { latestUserMessageText },
    logger: { warn: () => undefined, info: () => undefined, debug: () => undefined },
  };
}

test("usa la solicitud del snapshot de OpenCode sin pasar por Telegram", async () => {
  let remoteCalls = 0;
  const services = makeServices(
    [sessionState("ses_1", { runRequestText: "Revisa este proyecto y compáralo con el mío" })],
    async () => {
      remoteCalls += 1;
      return "";
    },
  );

  assert.equal(
    await resolveUserRequestText(services, "ses_1"),
    "Revisa este proyecto y compáralo con el mío",
  );
  assert.equal(remoteCalls, 0);
});

test("si el evento de inbox se perdió, consulta la API local y cachea el texto", async () => {
  let remoteCalls = 0;
  const session = sessionState("ses_1");
  const services = makeServices([session], async (sessionID) => {
    remoteCalls += 1;
    assert.equal(sessionID, "ses_1");
    return "Petición escrita directamente en OpenCode";
  });

  assert.equal(
    await resolveUserRequestText(services, "ses_1", { notBefore: Date.now() }),
    "Petición escrita directamente en OpenCode",
  );
  assert.equal(remoteCalls, 1);
  assert.equal(session.runRequestText, "Petición escrita directamente en OpenCode");

  assert.equal(
    await resolveUserRequestText(services, "ses_1"),
    "Petición escrita directamente en OpenCode",
  );
  assert.equal(remoteCalls, 1);
});

test("un subagente sin texto propio hereda la solicitud del padre", async () => {
  const parent = sessionState("ses_root", { runRequestText: "Petición del usuario raíz" });
  const child = sessionState("ses_child", { parentID: "ses_root" });
  const services = makeServices([parent, child], async () => {
    throw new Error("no debería consultarse la API remota");
  });

  assert.equal(await resolveUserRequestText(services, "ses_child"), "Petición del usuario raíz");
});

test("sin contexto disponible devuelve vacío y no inventa una solicitud", async () => {
  const services = makeServices([sessionState("ses_1")], async () => "");
  assert.equal(await resolveUserRequestText(services, "ses_1"), "");
  assert.equal(
    await resolveUserRequestText(services, "ses_1", { allowRemote: false }),
    "",
  );
});

test("el gate del plan exige cambio plan→build y turno anterior plan", () => {
  const planTurn = {
    requestText: "Planifica",
    resultText: "Plan",
    agentName: "plan",
    completedAt: 1,
  };
  assert.equal(
    shouldIncludePlanContextForRun(
      sessionState("ses_1", {
        agentName: "build",
        lastCompletedTurn: planTurn,
        lastAgentChange: { from: "plan", to: "build", at: 1 },
      }),
    ),
    true,
  );
  assert.equal(
    shouldIncludePlanContextForRun(
      sessionState("ses_1", {
        agentName: "build",
        lastCompletedTurn: planTurn,
      }),
    ),
    true,
  );
  assert.equal(
    shouldIncludePlanContextForRun(
      sessionState("ses_1", {
        agentName: "plan",
        lastCompletedTurn: planTurn,
        lastAgentChange: { from: "build", to: "plan", at: 1 },
      }),
    ),
    false,
  );
  assert.equal(
    shouldIncludePlanContextForRun(
      sessionState("ses_1", {
        agentName: "build",
        lastCompletedTurn: { ...planTurn, agentName: "build" },
        lastAgentChange: { from: "plan", to: "build", at: 1 },
      }),
    ),
    false,
  );
  assert.equal(shouldIncludePlanContextForRun(sessionState("ses_1")), false);
});

test("recupera el turno anterior solo si el run se abrió tras un cambio plan→build", async () => {
  const turn = {
    requestText: "Analiza el proyecto y propón un plan",
    resultText: "Plan: 1. editar A; 2. ejecutar tests",
    agentName: "plan",
    modelName: "modelo",
    completedAt: 1000,
  };
  const gated = sessionState("ses_1", {
    includePlanContextForCurrentRun: true,
    lastCompletedTurn: turn,
  });
  const services = makeServices([gated], async () => {
    throw new Error("no debería consultarse la API remota");
  });

  assert.deepEqual(
    await resolvePreviousTurnContext(services, "ses_1", { notBefore: 2000 }),
    turn,
  );

  const notGated = sessionState("ses_2", {
    includePlanContextForCurrentRun: false,
    lastCompletedTurn: turn,
  });
  const other = makeServices([notGated], async () => "");
  assert.equal(await resolvePreviousTurnContext(other, "ses_2", { notBefore: 2000 }), null);
});

test("si no conserva el turno, consulta la API local y lo cachea", async () => {
  const session = sessionState("ses_1", { includePlanContextForCurrentRun: true });
  const services = makeServices([session], async () => "");
  let calls = 0;
  (services.formInteractions as any).previousTurn = async (
    sessionID: string,
    before: number,
  ) => {
    calls += 1;
    assert.equal(sessionID, "ses_1");
    assert.equal(before, 5000);
    return {
      requestText: "Planifica",
      resultText: "Plan completo",
      agentName: "plan",
      completedAt: 4000,
    };
  };

  const turn = await resolvePreviousTurnContext(services, "ses_1", { notBefore: 5000 });
  assert.equal(turn?.resultText, "Plan completo");
  assert.equal(turn?.requestText, "Planifica");
  assert.equal(session.lastCompletedTurn?.requestText, "Planifica");

  // La segunda consulta usa el estado cacheado y no vuelve a la API.
  await resolvePreviousTurnContext(services, "ses_1", { notBefore: 5000 });
  assert.equal(calls, 1);
});

test("un subagente usa el turno plan del padre", async () => {
  const parent = sessionState("ses_root", {
    includePlanContextForCurrentRun: true,
    lastCompletedTurn: {
      requestText: "Plan del usuario",
      resultText: "Resultado del plan",
      agentName: "plan",
      completedAt: 1000,
    },
  });
  const child = sessionState("ses_child", { parentID: "ses_root" });
  const services = makeServices([parent, child], async () => {
    throw new Error("no debería consultarse la API remota");
  });

  const turn = await resolvePreviousTurnContext(services, "ses_child", { notBefore: 2000 });
  assert.equal(turn?.resultText, "Resultado del plan");
});

test("sin notBefore no se consulta la API para no atribuir el turno actual", async () => {
  const session = sessionState("ses_1", { includePlanContextForCurrentRun: true });
  const services = makeServices([session], async () => "");
  let calls = 0;
  (services.formInteractions as any).previousTurn = async () => {
    calls += 1;
    return null;
  };

  assert.equal(await resolvePreviousTurnContext(services, "ses_1"), null);
  assert.equal(calls, 0);
});

test("tras un reinicio infiere el plan si el agente actual es build y la API lo confirma", async () => {
  const session = sessionState("ses_1", { agentName: "build" });
  const services = makeServices([session], async () => "");
  let calls = 0;
  (services.formInteractions as any).previousTurn = async () => {
    calls += 1;
    return {
      requestText: "Planifica",
      resultText: "Plan recuperado",
      agentName: "plan",
      completedAt: 4000,
    };
  };

  const turn = await resolvePreviousTurnContext(services, "ses_1", { notBefore: 5000 });
  assert.equal(turn?.resultText, "Plan recuperado");
  assert.equal(session.lastCompletedTurn?.resultText, "Plan recuperado");

  // El contexto inferido queda cacheado y el gate se activa para el run.
  assert.equal(session.includePlanContextForCurrentRun, true);
  const cached = await resolvePreviousTurnContext(services, "ses_1", { notBefore: 5000 });
  assert.equal(cached?.resultText, "Plan recuperado");
  assert.equal(calls, 1);

  // Si la API devuelve un turno de build, no se envía como contexto de plan.
  const other = sessionState("ses_2", { agentName: "build" });
  const otherServices = makeServices([other], async () => "");
  (otherServices.formInteractions as any).previousTurn = async () => ({
    requestText: "Build",
    resultText: "Resultado de build",
    agentName: "build",
    completedAt: 4000,
  });
  assert.equal(
    await resolvePreviousTurnContext(otherServices, "ses_2", { notBefore: 5000 }),
    null,
  );
});
