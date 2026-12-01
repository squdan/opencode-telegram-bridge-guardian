/*
 * Contratos estáticos de los callbacks de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Telegram limita answerCallbackQuery a 200 caracteres y callback_data a 64
 * bytes. Estos tests recorren el código fuente para que una clave nueva no
 * rompa el botón silenciosamente.
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { en } from "../plugins/telegram-bridge-guardian/shared/i18n/en.ts";
import { es } from "../plugins/telegram-bridge-guardian/shared/i18n/es.ts";
import {
  actionData,
  fitsCallbackData,
  parseTelegramAction,
} from "../plugins/telegram-bridge-guardian/telegram/presentation/actions.ts";

const CALLBACK_ANSWER_MAX_LENGTH = 200;
const CALLBACKS_DIR = path.resolve("plugins/telegram-bridge-guardian/telegram/callbacks");
const PERMISSION_SERVICE = path.resolve(
  "plugins/telegram-bridge-guardian/opencode/services/permission.service.ts",
);

const ANSWER_KEY = /answerCallback\s*\(\s*[\w.]+\s*,\s*t\(\s*"([^"]+)"/g;
const ANSWER_LITERAL = /answerCallback\s*\(\s*[\w.]+\s*,\s*"([^"]*)"/g;

function sourceFiles(): string[] {
  const callbacks = fs
    .readdirSync(CALLBACKS_DIR)
    .filter((name) => name.endsWith(".ts"))
    .map((name) => path.join(CALLBACKS_DIR, name));
  return [...callbacks, PERMISSION_SERVICE];
}

function collect(pattern: RegExp): Array<{ file: string; value: string }> {
  const found: Array<{ file: string; value: string }> = [];
  for (const file of sourceFiles()) {
    const source = fs.readFileSync(file, "utf8");
    pattern.lastIndex = 0;
    let match = pattern.exec(source);
    while (match !== null) {
      found.push({ file: path.basename(file), value: match[1] });
      match = pattern.exec(source);
    }
  }
  return found;
}

test("los textos de answerCallback usan i18n y no superan 200 caracteres", () => {
  const keys = collect(ANSWER_KEY);
  const literals = collect(ANSWER_LITERAL);
  assert.ok(keys.length > 0, "no se encontró ningún answerCallback con t(\"clave\")");
  assert.deepEqual(
    literals.map(({ file, value }) => `${file}: ${value}`),
    [],
    "answerCallback no debe usar texto visible hardcodeado",
  );

  const violations: string[] = [];
  for (const { file, value } of keys) {
    const key = value as keyof typeof en;
    if (!(key in en) || !(key in es)) {
      violations.push(`${file}: clave desconocida ${value}`);
      continue;
    }
    for (const [locale, dictionary] of [
      ["en", en],
      ["es", es],
    ] as const) {
      const length = dictionary[key].length;
      if (length > CALLBACK_ANSWER_MAX_LENGTH) {
        violations.push(`${file}: ${locale}.${value} mide ${length}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test("cada acción tipada genera callback_data válido y vuelve a parsearse", () => {
  const token = "abcdef0123456789";
  const cases: Array<{ data: string; kind: string }> = [
    { data: actionData.permission(token, "once"), kind: "permission" },
    { data: actionData.permission(token, "always"), kind: "permission" },
    { data: actionData.permission(token, "reject"), kind: "permission" },
    { data: actionData.permissionDetails(token), kind: "permission-details" },
    { data: actionData.permissionCommand(token, 0), kind: "permission-command" },
    { data: actionData.permissionLocal(token, 1), kind: "permission-local" },
    { data: actionData.permissionLlm(token, 2), kind: "permission-llm" },
    { data: actionData.analyze(token), kind: "analyze" },
    { data: actionData.result(token), kind: "result" },
    { data: actionData.request(token), kind: "request" },
    { data: actionData.runStatus(token), kind: "run-status" },
    { data: actionData.session("ses_1"), kind: "session" },
    { data: actionData.dashboardRefresh(), kind: "dashboard" },
    { data: actionData.dashboardPending(), kind: "dashboard" },
    { data: actionData.dashboardDetails("ses_1"), kind: "dashboard" },
    { data: actionData.dashboardAuto("ses_1"), kind: "dashboard" },
    { data: actionData.mode("build"), kind: "mode" },
    { data: actionData.auditSession("ses_1"), kind: "audit-session" },
    { data: actionData.auditPage("ses_1", 9), kind: "audit-page" },
    { data: actionData.auditDetail(token), kind: "audit-detail" },
    { data: actionData.autoApprovalDetail(token), kind: "auto-approval-detail" },
    { data: actionData.language("es"), kind: "language" },
    { data: actionData.languageConnection("en"), kind: "language-connection" },
    { data: actionData.sessionInterrupt("ses_1"), kind: "session-interrupt" },
    { data: actionData.sessionInterrupt("ses_1", true), kind: "session-interrupt" },
  ];

  for (const { data, kind } of cases) {
    assert.ok(data.length > 0, `callback_data vacío (${kind})`);
    assert.equal(fitsCallbackData(data), true, `callback_data demasiado largo: ${data}`);
    assert.equal(parseTelegramAction(data).kind, kind, `parseo inesperado: ${data}`);
  }
});
