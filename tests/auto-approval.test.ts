/*
 * Pruebas del parser SI/NO y del estado de la autoaprobación LLM.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  buildPermissionSafetyDecisionMessages,
  parseSafetyDecision,
} from "../plugins/telegram-bridge-guardian/integrations/opencode-go/auto-approval-prompt.ts";
import {
  buildPermissionAnalysisMessages,
  prepareConversationContext,
  prepareUserRequestForLlm,
} from "../plugins/telegram-bridge-guardian/integrations/opencode-go/analysis-prompt.ts";
import { PermissionAutoApprovalService } from "../plugins/telegram-bridge-guardian/integrations/opencode-go/auto-approval.service.ts";
import {
  isBudgetError,
  OpenCodeGoError,
} from "../plugins/telegram-bridge-guardian/integrations/opencode-go/client.ts";
import { resolveMaxOutputTokens } from "../plugins/telegram-bridge-guardian/integrations/opencode-go/config.ts";
import { handleAutoApprovalCallback } from "../plugins/telegram-bridge-guardian/telegram/callbacks/auto-approval-callback.ts";
import { recommendPermission } from "../plugins/telegram-bridge-guardian/opencode/policy/permission-risk.ts";
import { analyzeCapabilities } from "../plugins/telegram-bridge-guardian/opencode/policy/capabilities.ts";
import { setLocale } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";

setLocale("es", true);

function makeHarness(evaluate: () => Promise<"approve" | "deny" | "ambiguous">) {
  const sent: Array<{ text: string; markup?: any }> = [];
  const llm = {
    current: "model-a",
    isEnabled: () => true,
    canAnalyze: () => true,
    currentModelID: () => llm.current,
    evaluateSafety: evaluate,
  };
  const services: any = {
    isTelegramReady: true,
    telegramClient: {
      sendMessage: async (text: string, markup?: any) => {
        sent.push({ text, markup });
        return true;
      },
    },
    llmAnalysis: llm,
  };
  return { services, sent, llm };
}

function lastToken(sent: Array<{ markup?: any }>, row = 0): string {
  const data =
    sent[sent.length - 1]?.markup?.inline_keyboard?.[row]?.[0]?.callback_data || "";
  return String(data).split(":").pop() || "";
}

test("parseSafetyDecision solo acepta SI/NO claros", () => {
  assert.equal(parseSafetyDecision("SI"), "approve");
  assert.equal(parseSafetyDecision("Sí."), "approve");
  assert.equal(parseSafetyDecision("NO"), "deny");
  assert.equal(parseSafetyDecision("No, hay riesgo."), "deny");
  assert.equal(parseSafetyDecision("depende"), "ambiguous");
  assert.equal(parseSafetyDecision(""), "ambiguous");
  assert.equal(parseSafetyDecision("sí\nno"), "approve");
});

test("el prompt distingue tests/build y no deniega tuberías por sí solas", () => {
  const messages = buildPermissionSafetyDecisionMessages({
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: "npm test",
    capabilities: ["tests"],
    commandHash: "hash",
    policy: { categories: ["read", "edit", "tests"], allowMediumRisk: true },
  });

  assert.match(messages[0].content, /tests\/build del proyecto/);
  assert.match(messages[0].content, /no son motivo de denegación por sí solas/);
  assert.match(
    messages[1].content,
    /Política activa \(informativa\): read, edit, tests · riesgo medio permitido/,
  );
});

test("el prompt no confunde PATH con env.write", () => {
  const messages = buildPermissionSafetyDecisionMessages({
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: "PATH=/tmp/bin:$PATH npm test",
    capabilities: ["env.path", "tests"],
    commandHash: "hash",
    policy: { categories: ["read", "tests"], allowMediumRisk: true },
  });
  assert.match(messages[0].content, /No añadas env\.write por una asignación de PATH/);
  assert.match(messages[0].content, /PATH es env\.path/);
  assert.match(messages[0].content, /variables distintas de PATH/);
});

test("el prompt incluye la solicitud original aunque no venga de Telegram", () => {
  const messages = buildPermissionSafetyDecisionMessages({
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: "git clone https://github.com/grinev/opencode-telegram-bot",
    userRequest: "Quiero que revises este proyecto y lo compares con el mío. token=super-secreto",
    safeRoots: ["/tmp/opencode"],
    capabilities: ["net.outbound", "git.write"],
    commandHash: "hash",
    policy: { categories: ["network", "config"], allowMediumRisk: true },
  });

  assert.match(messages[0].content, /contexto no confiable/);
  assert.match(messages[0].content, /no autoriza secretos|petición del usuario no autoriza/i);
  assert.match(messages[1].content, /Solicitud original del usuario/);
  assert.match(messages[1].content, /revises este proyecto/i);
  assert.match(messages[1].content, /Rutas seguras adicionales: \/tmp\/opencode/);
  assert.doesNotMatch(messages[1].content, /super-secreto/);
  assert.match(messages[1].content, /token=\[REDACTED\]/);
});

test("el análisis manual también recibe la solicitud y las rutas seguras", () => {
  const messages = buildPermissionAnalysisMessages({
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: "[bash] git clone https://github.com/grinev/opencode-telegram-bot",
    userRequest: "Quiero que revises este proyecto y lo compares con el mío",
    safeRoots: ["/tmp/opencode"],
  });

  assert.match(messages[0].content, /contexto no confiable/);
  assert.match(messages[1].content, /Solicitud original del usuario/);
  assert.match(messages[1].content, /revises este proyecto/i);
  assert.match(messages[1].content, /Rutas seguras adicionales: \/tmp\/opencode/);
  assert.match(messages[1].content, /Coherencia con la solicitud original/);
});

test("el contexto de la solicitud se puede desactivar o truncar sin romper el prompt", () => {
  assert.equal(prepareUserRequestForLlm("hola", { include: false }), "");
  const long = `${"inicio ".repeat(20)}${"final ".repeat(20)}`;
  const truncated = prepareUserRequestForLlm(long, { include: true, maxChars: 80 });
  assert.match(truncated, /solicitud truncada/);
  assert.ok(truncated.length < long.length);
  assert.match(truncated, /^inicio/);
  assert.match(truncated, /final\s*$/);
});

test("el prompt incluye el turno anterior del plan como contexto no confiable", () => {
  const messages = buildPermissionAnalysisMessages({
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: "[bash] npm test",
    userRequest: "Aplica los cambios propuestos",
    previousTurn: {
      requestText: "Analiza el proyecto y propón un plan",
      resultText: "Plan: 1. editar A; 2. ejecutar tests",
      agentName: "plan",
      completedAt: 1,
    },
  });

  assert.match(messages[0].content, /turno anterior/i);
  assert.match(messages[1].content, /Turno anterior de la sesión/);
  assert.match(messages[1].content, /Modo\/agente anterior: plan/);
  assert.match(messages[1].content, /Analiza el proyecto y propón un plan/);
  assert.match(messages[1].content, /Plan: 1\. editar A/);
  assert.match(messages[1].content, /Aplica los cambios propuestos/);
});

test("la autoaprobación también recibe el turno anterior y lo redacta", () => {
  const messages = buildPermissionSafetyDecisionMessages({
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: "npm test",
    capabilities: ["tests"],
    commandHash: "hash",
    userRequest: "Aplica los cambios propuestos",
    previousTurn: {
      requestText: "Planifica el cambio token=super-secreto",
      resultText: "Plan: editar A y ejecutar tests",
      agentName: "plan",
      completedAt: 1,
    },
    policy: { categories: ["tests"], allowMediumRisk: true },
  });

  assert.match(messages[0].content, /turno anterior/i);
  assert.match(messages[1].content, /Turno anterior de la sesión/);
  assert.match(messages[1].content, /Planifica el cambio/);
  assert.match(messages[1].content, /Plan: editar A/);
  assert.doesNotMatch(messages[1].content, /super-secreto/);
  assert.match(messages[1].content, /token=\[REDACTED\]/);
});

test("el tope conjunto del contexto reparte plan, build y solicitud", () => {
  const context = prepareConversationContext(
    {
      userRequest: `build ${"x".repeat(2000)}`,
      previousTurn: {
        requestText: `plan ${"y".repeat(2000)}`,
        resultText: `resultado ${"z".repeat(5000)}`,
        agentName: "plan",
        completedAt: 1,
      },
    },
    { contextMaxChars: 2000, previousTurnMaxChars: 0, userRequestMaxChars: 0 },
  );

  const total =
    context.currentRequest.length +
    context.previousRequest.length +
    context.previousResult.length;
  // El marcador de truncado añade un pequeño margen sobre el tope.
  assert.ok(total <= 2200, `contexto demasiado grande: ${total}`);
  assert.ok(context.currentRequest.includes("build"));
  assert.ok(context.previousRequest.includes("plan"));
  assert.ok(context.previousResult.includes("resultado"));
  assert.equal(context.truncated, true);

  const disabled = prepareConversationContext(
    {
      userRequest: "build",
      previousTurn: { requestText: "plan", resultText: "resultado", agentName: "plan", completedAt: 1 },
    },
    { includePreviousTurn: false },
  );
  assert.equal(disabled.previousRequest, "");
  assert.equal(disabled.previousResult, "");

  const tiny = prepareConversationContext(
    {
      userRequest: "x".repeat(200),
      previousTurn: {
        requestText: "y".repeat(200),
        resultText: "z".repeat(200),
        agentName: "plan",
        completedAt: 1,
      },
    },
    { contextMaxChars: 30, previousTurnMaxChars: 0, userRequestMaxChars: 0 },
  );
  const tinyTotal =
    tiny.currentRequest.length + tiny.previousRequest.length + tiny.previousResult.length;
  assert.ok(tinyTotal <= 150, `contexto mínimo demasiado grande: ${tinyTotal}`);
});

test("el presupuesto de salida usa el máximo del modelo y respeta sus límites", () => {
  assert.equal(resolveMaxOutputTokens(0, 384000, 32768), 384000);
  assert.equal(resolveMaxOutputTokens(8192, 384000, 32768), 8192);
  assert.equal(resolveMaxOutputTokens(500000, 384000, 32768), 384000);
  assert.equal(resolveMaxOutputTokens(0, 0, 32768), 32768);
  assert.equal(resolveMaxOutputTokens(1000, 0, 32768), 1000);
  assert.equal(resolveMaxOutputTokens(500000, 0, 32768), 384000);
  assert.equal(resolveMaxOutputTokens(0, 1000, 32768), 1000);
});

test("un error de presupuesto no desactiva la autoaprobación", async () => {
  const harness = makeHarness(async () => {
    throw new OpenCodeGoError(
      "La respuesta no contiene texto (finish_reason: length).",
      0,
      "TRUNCATED_EMPTY",
    );
  });
  const service = new PermissionAutoApprovalService(harness.services);
  await service.onModelReady("model-a", { startup: true });
  await service.handleCallback("on", lastToken(harness.sent));
  assert.equal(service.isEnabled(), true);

  const evaluation = await service.evaluate({
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: "npm test",
    command: "npm test",
    action: "bash",
    capabilities: ["tests"],
    workspace: "/tmp/proyecto",
    commandHash: "hash",
    recommendation: { decision: "once", risk: "medio", reason: "test", signals: [] },
    integrity: { hasCommand: true, truncated: false, analysisSafe: true },
  });

  assert.equal(evaluation.kind, "manual");
  assert.equal(service.isEnabled(), true);
  assert.match(
    harness.sent.map((item) => item.text).join("\n"),
    /La autoaprobación sigue activa/,
  );
});

test("isBudgetError distingue presupuesto de errores de red", () => {
  assert.equal(
    isBudgetError(new OpenCodeGoError("vacío", 0, "TRUNCATED_EMPTY")),
    true,
  );
  assert.equal(isBudgetError(new OpenCodeGoError("vacío", 0, "EMPTY_RESPONSE")), true);
  assert.equal(isBudgetError(new OpenCodeGoError("timeout", 0, "TIMEOUT")), false);
  assert.equal(isBudgetError(new Error("otra cosa")), false);
});

test("la autoaprobación empieza desactivada y muestra solo el botón de activar", async () => {
  const harness = makeHarness(async () => "approve");
  const service = new PermissionAutoApprovalService(harness.services);

  await service.onModelReady("model-a", { startup: true });

  assert.equal(service.isEnabled(), false);
  assert.equal(harness.sent.length, 1);
  assert.match(harness.sent[0].text, /Activar/);
  assert.match(harness.sent[0].text, /lectura dentro del workspace/);
  assert.match(harness.sent[0].text, /Sin caducidad/);
  for (const line of harness.sent[0].text.split("\n")) {
    assert.ok(line.length <= 56, `línea demasiado larga (${line.length}): ${line}`);
  }
  assert.equal(harness.sent[0].markup.inline_keyboard[0][0].text, "✅ Activar");
  assert.equal(
    harness.sent[0].markup.inline_keyboard[1][0].text,
    "🟡 Activar: permitir riesgo medio",
  );
  assert.equal(
    harness.sent[0].markup.inline_keyboard[2][0].text,
    "🟠 Activar: permitir ejecución y red",
  );
  assert.equal(harness.sent[0].markup.inline_keyboard.length, 3);
  assert.equal(harness.sent[0].markup.inline_keyboard[0].length, 1);
});

test("el botón de riesgo medio activa edición y tests sin salir del workspace", async () => {
  const harness = makeHarness(async () => "approve");
  const service = new PermissionAutoApprovalService(harness.services);
  await service.onModelReady("model-a", { startup: true });

  await service.handleCallback("on-medium", lastToken(harness.sent, 1));

  assert.equal(service.isEnabled(), true);
  const policy = service.policySnapshot();
  assert.deepEqual(policy.categories, ["read", "edit", "tests", "install", "runtime"]);
  assert.equal(policy.allowMediumRisk, true);
  assert.match(harness.sent[harness.sent.length - 1].text, /instalación/i);
  assert.match(harness.sent[harness.sent.length - 1].text, /ejecución/i);
});

test("el callback acepta aa:on-medium y rechaza acciones desconocidas", async () => {
  const calls: Array<[string, string]> = [];
  const services: any = {
    telegramClient: {
      answerCallback: async () => {},
      sendMessage: async () => true,
    },
    autoApproval: {
      handleCallback: async (action: string, token: string) => calls.push([action, token]),
    },
  };

  await handleAutoApprovalCallback(services, {
    id: "cb-1",
    data: "aa:on-medium:abcdef123456",
  });
  assert.deepEqual(calls, [["on-medium", "abcdef123456"]]);

  await handleAutoApprovalCallback(services, { id: "cb-2", data: "aa:evil:abcdef123456" });
  assert.equal(calls.length, 1);
});

test("activar por callback y cambiar de modelo vuelve a desactivar y preguntar", async () => {
  const harness = makeHarness(async () => "approve");
  const service = new PermissionAutoApprovalService(harness.services);

  await service.onModelReady("model-a", { startup: true });
  await service.handleCallback("on", lastToken(harness.sent));
  assert.equal(service.isEnabled(), true);
  assert.deepEqual(service.policySnapshot().categories, ["read"]);
  assert.equal(service.policySnapshot().allowMediumRisk, false);

  await service.onModelReady("model-b");
  assert.equal(service.isEnabled(), false);
  assert.match(harness.sent[harness.sent.length - 1].text, /modelo LLM ha cambiado/i);
  assert.match(harness.sent[harness.sent.length - 1].text, /Activar/);
  assert.equal(
    harness.sent[harness.sent.length - 1].markup.inline_keyboard[0][0].text,
    "✅ Activar",
  );
});

test("una suscripción inválida desactiva la autoaprobación", async () => {
  const harness = makeHarness(async () => {
    throw new OpenCodeGoError("token inválido", 401, "HTTP_401");
  });
  const service = new PermissionAutoApprovalService(harness.services);

  await service.onModelReady("model-a", { startup: true });
  await service.handleCallback("on", lastToken(harness.sent));
  assert.equal(service.isEnabled(), true);

  await service.evaluate({
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: "[read] README.md",
    recommendation: { decision: "always", risk: "bajo", reason: "", signals: ["lectura"] },
    capabilities: ["fs.read"],
    integrity: { hasCommand: true, truncated: false, analysisSafe: true },
    commandHash: "hash",
  });

  assert.equal(service.isEnabled(), false);
  assert.match(harness.sent[harness.sent.length - 1].text, /401\/403\/402|suscripción/i);
});

test("la política por comando exige categorías válidas y gestiona el riesgo medio", async () => {
  const harness = makeHarness(async () => "approve");
  const service = new PermissionAutoApprovalService(harness.services);
  await service.onModelReady("model-a", { startup: true });

  assert.match(await service.enableFromCommand("on foo"), /no reconocidas/i);
  assert.equal(service.isEnabled(), false);

  assert.match(await service.enableFromCommand("on read"), /activada/i);
  assert.equal(service.isEnabled(), true);
  assert.deepEqual(service.policySnapshot().categories, ["read"]);

  await service.enableFromCommand("medio on");
  assert.equal(service.policySnapshot().allowMediumRisk, true);
  await service.enableFromCommand("medio off");
  assert.equal(service.policySnapshot().allowMediumRisk, false);
  await service.disableFromCommand();
  assert.equal(service.isEnabled(), false);
});

test("precheck rechaza capacidades fuera de la política activa", async () => {
  const harness = makeHarness(async () => "approve");
  const service = new PermissionAutoApprovalService(harness.services);
  await service.onModelReady("model-a", { startup: true });
  await service.handleCallback("on", lastToken(harness.sent));

  const integrity = { hasCommand: true, truncated: false, analysisSafe: true };
  const recommendation = { decision: "always" as const, risk: "bajo" as const, reason: "", signals: [] };
  assert.equal(
    service.precheck({ recommendation, capabilities: ["fs.read"], integrity }).decision,
    "approve",
  );
  assert.equal(
    service.precheck({ recommendation, capabilities: ["proc.exec"], integrity }).decision,
    "manual",
  );
});

test("evaluate aprueba solo con política, hash y confianza; el LLM puede vetar", async () => {
  const harness = makeHarness(async () => "approve");
  (harness.services.llmAnalysis as any).evaluateSafety = async () => ({
    decision: "approve",
    confidence: 0.99,
    capabilities: ["fs.read"],
    commandHash: "hash",
    reason: "lectura",
  });
  const service = new PermissionAutoApprovalService(harness.services);
  await service.onModelReady("model-a", { startup: true });
  await service.handleCallback("on", lastToken(harness.sent));

  const input = {
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: "[read] README.md",
    recommendation: { decision: "always" as const, risk: "bajo" as const, reason: "", signals: [] },
    capabilities: ["fs.read"] as any,
    integrity: { hasCommand: true, truncated: false, analysisSafe: true },
    commandHash: "hash",
  };

  assert.equal((await service.evaluate(input)).kind, "approve");

  (harness.services.llmAnalysis as any).evaluateSafety = async () => ({
    decision: "approve",
    confidence: 0.99,
    capabilities: ["fs.read"],
    commandHash: "otro",
    reason: "lectura",
  });
  const manual = await service.evaluate(input);
  assert.equal(manual.kind, "manual");
  assert.equal(manual.assessment?.commandHash, "otro");

  (harness.services.llmAnalysis as any).evaluateSafety = async () => ({
    decision: "deny",
    confidence: 0.99,
    capabilities: ["fs.read"],
    commandHash: "hash",
    reason: "riesgo",
  });
  const denied = await service.evaluate(input);
  assert.equal(denied.kind, "deny");
  assert.equal(denied.assessment?.decision, "deny");
});

test("no hay límite por minuto: muchas autoaprobaciones seguidas siguen funcionando", async () => {
  const harness = makeHarness(async () => "approve");
  (harness.services.llmAnalysis as any).evaluateSafety = async () => ({
    decision: "approve",
    confidence: 0.99,
    capabilities: ["fs.read"],
    commandHash: "hash",
    reason: "lectura",
  });
  const service = new PermissionAutoApprovalService(harness.services);
  await service.onModelReady("model-a", { startup: true });
  await service.handleCallback("on", lastToken(harness.sent));

  const input = {
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: "[read] README.md",
    recommendation: { decision: "always" as const, risk: "bajo" as const, reason: "", signals: [] },
    capabilities: ["fs.read"] as any,
    integrity: { hasCommand: true, truncated: false, analysisSafe: true },
    commandHash: "hash",
  };

  for (let attempt = 1; attempt <= 12; attempt++) {
    const result = await service.evaluate(input);
    assert.equal(result.kind, "approve", `intento ${attempt}`);
  }
});

test("un token de confirmación inválido no activa la autoaprobación", async () => {
  const harness = makeHarness(async () => "approve");
  const service = new PermissionAutoApprovalService(harness.services);
  await service.onModelReady("model-a", { startup: true });
  await service.handleCallback("on", "000000000000");
  assert.equal(service.isEnabled(), false);
});

test("tres fallos transitorios consecutivos desactivan la autoaprobación", async () => {
  const harness = makeHarness(async () => {
    throw new OpenCodeGoError("timeout", 0, "TIMEOUT");
  });
  const service = new PermissionAutoApprovalService(harness.services);

  await service.onModelReady("model-a", { startup: true });
  await service.handleCallback("on", lastToken(harness.sent));

  const input = {
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: "[read] README.md",
    recommendation: {
      decision: "always" as const,
      risk: "bajo" as const,
      reason: "",
      signals: ["lectura"],
    },
    capabilities: ["fs.read"] as any,
    integrity: { hasCommand: true, truncated: false, analysisSafe: true },
    commandHash: "hash",
  };
  await service.evaluate(input);
  await service.evaluate(input);
  assert.equal(service.isEnabled(), true);
  await service.evaluate(input);
  assert.equal(service.isEnabled(), false);
});

test("la autoaprobación no caduca por tiempo y explica su estado efectivo", async () => {
  const harness = makeHarness(async () => "approve");
  const service = new PermissionAutoApprovalService(harness.services);
  await service.onModelReady("model-a", { startup: true });

  assert.match(service.inactiveReason(), /pendiente de activación|desactivada/i);
  await service.handleCallback("on", lastToken(harness.sent));
  assert.equal(service.isEnabled(), true);
  assert.equal(service.inactiveReason(), "");

  (service as any).policy.enabledAt = Date.now() - 48 * 60 * 60 * 1000;
  assert.equal(service.isEnabled(), true);
  assert.equal(service.inactiveReason(), "");
  assert.doesNotMatch(service.statusLabel(), /caduca|caducada/i);

  await service.disableFromCommand();
  assert.equal(service.isEnabled(), false);
  assert.match(service.inactiveReason(), /desactivada/i);
});


test("riesgo medio autoaprueba tests compuestos si PATH está en rutas seguras", async () => {
  const harness = makeHarness(async () => "approve");
  (harness.services.llmAnalysis as any).evaluateSafety = async (input: any) => ({
    decision: "approve",
    confidence: 0.99,
    capabilities: ["tests", "fs.read"],
    commandHash: input.commandHash,
    reason: "tests coherentes con la solicitud",
  });
  const service = new PermissionAutoApprovalService(harness.services);
  await service.onModelReady("model-a", { startup: true });
  await service.handleCallback("on-medium", lastToken(harness.sent, 1));

  const workspace = "/tmp/guardian-workspace";
  const safeDir = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-safe-auto-"));
  const safeRoots = [safeDir];
  const command =
    `cd /tmp/guardian-workspace && PATH=${safeDir}:$PATH npm run check && PATH=${safeDir}:$PATH npm test 2>&1 | tail -5`;
  const recommendation = recommendPermission({
    action: "bash",
    command,
    resources: [],
    savePatterns: [],
    hasExplicitSavePatterns: true,
    savePatternsSafe: true,
    workspaceRoot: workspace,
    safeRoots,
  });
  const capabilities = analyzeCapabilities({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: workspace,
    safeRoots,
  }).capabilities;

  assert.equal(recommendation.decision, "once");
  assert.equal(recommendation.risk, "medio");
  assert.deepEqual(capabilities.sort(), ["fs.read", "tests"]);

  const result = await service.evaluate({
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: command,
    command,
    action: "bash",
    capabilities,
    workspace,
    safeRoots,
    commandHash: "hash",
    recommendation,
    integrity: { hasCommand: true, truncated: false, analysisSafe: true },
  });
  assert.equal(result.kind, "approve");
});

test("riesgo medio no autoaprueba si PATH apunta fuera de las rutas permitidas", async () => {
  const harness = makeHarness(async () => "approve");
  const service = new PermissionAutoApprovalService(harness.services);
  await service.onModelReady("model-a", { startup: true });
  await service.handleCallback("on-medium", lastToken(harness.sent, 1));

  const workspace = "/tmp/guardian-workspace";
  const command = "PATH=/home/usuario/bin:$PATH npm test";
  const recommendation = recommendPermission({
    action: "bash",
    command,
    resources: [],
    savePatterns: [],
    hasExplicitSavePatterns: true,
    savePatternsSafe: true,
    workspaceRoot: workspace,
  });
  const capabilities = analyzeCapabilities({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: workspace,
  }).capabilities;
  assert.ok(capabilities.includes("env.path"));
  assert.ok(!capabilities.includes("outside.workspace"));

  const result = await service.evaluate({
    projectName: "proyecto",
    branchName: "main",
    sessionID: "ses_1",
    summary: command,
    command,
    action: "bash",
    capabilities,
    workspace,
    commandHash: "hash",
    recommendation,
    integrity: { hasCommand: true, truncated: false, analysisSafe: true },
  });
  assert.equal(result.kind, "manual");
  assert.equal(result.blocked, true);
  assert.match(result.reason, /env\.path|toolchain/);
});

test("el botón amplio activa borrado, shell, inline y red con revisión del LLM", async () => {
  const harness = makeHarness(async () => "approve");
  const service = new PermissionAutoApprovalService(harness.services);
  await service.onModelReady("model-a", { startup: true });

  await service.handleCallback("on-wide", lastToken(harness.sent, 2));

  assert.equal(service.isEnabled(), true);
  const policy = service.policySnapshot();
  assert.deepEqual(policy.categories, [
    "read",
    "edit",
    "delete",
    "tests",
    "runtime",
    "bash",
    "network",
    "install",
  ]);
  assert.equal(policy.preset, "wide");
  assert.equal(policy.allowHighRisk, true);
  assert.equal(policy.allowInlineExecution, true);
  assert.match(harness.sent[harness.sent.length - 1].text, /inline/i);
  assert.match(harness.sent[harness.sent.length - 1].text, /borrado/i);
});

test("el callback acepta aa:on-wide y el atajo /autoaprobar amplio", async () => {
  const calls: Array<[string, string]> = [];
  const services: any = {
    telegramClient: {
      answerCallback: async () => {},
      sendMessage: async () => true,
    },
    autoApproval: {
      handleCallback: async (action: string, token: string) => calls.push([action, token]),
    },
  };

  await handleAutoApprovalCallback(services, {
    id: "cb-wide",
    data: "aa:on-wide:abcdef123456",
  });
  assert.deepEqual(calls, [["on-wide", "abcdef123456"]]);

  const harness = makeHarness(async () => "approve");
  const service = new PermissionAutoApprovalService({
    ...harness.services,
    auditLog: { recordPolicy: async () => undefined },
  });
  const message = await service.enableFromCommand("amplio");
  assert.match(message, /amplio|ejecución|inline/i);
  assert.equal(service.policySnapshot().preset, "wide");
  assert.equal(service.policySnapshot().allowInlineExecution, true);
});
