/*
 * Pruebas del comando /audit como selector de sesiones activas.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { AuditCommand } from "../plugins/telegram-bridge-guardian/telegram/commands/audit.command.ts";
import { resetLocaleForTests } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";

resetLocaleForTests("es", true);

test("lista solo sesiones raíz activas y ofrece un botón por sesión", async () => {
  const sent: Array<{ text: string; markup?: any }> = [];
  const services: any = {
    sessionStatesByID: new Map([
      [
        "ses_1",
        {
          sessionID: "ses_1",
          title: "Activa",
          running: true,
          executing: false,
          status: "busy",
          lastActivityAt: 2,
          startedAt: 1,
        },
      ],
      [
        "ses_2",
        {
          sessionID: "ses_2",
          title: "Inactiva",
          running: false,
          executing: false,
          status: "idle",
          lastActivityAt: 1,
          startedAt: 1,
        },
      ],
    ]),
    sessionTree: { isSubagentSession: () => false },
    pendingPermissionCardsByToken: new Map(),
    pendingFormTitleBySessionID: new Map(),
    auditLog: { formatPolicy: () => "políticas" },
  };
  const command = new AuditCommand();
  await command.execute({
    services,
    text: "/audit",
    command: "/audit",
    args: "",
    message: {} as any,
    reply: async (text: string, markup?: any) => {
      sent.push({ text, markup });
      return true;
    },
  });
  assert.match(sent[0]!.text, /Sesiones activas en curso/);
  assert.match(sent[0]!.text, /Activa/);
  assert.doesNotMatch(sent[0]!.text, /Inactiva/);
  assert.equal(
    sent[0]!.markup?.inline_keyboard[0]?.[0]?.callback_data,
    "audit:ses_1",
  );
});

test("sin sesiones activas responde con el aviso correspondiente", async () => {
  const sent: string[] = [];
  const services: any = {
    sessionStatesByID: new Map(),
    sessionTree: { isSubagentSession: () => false },
    pendingPermissionCardsByToken: new Map(),
    pendingFormTitleBySessionID: new Map(),
    auditLog: { formatPolicy: () => "políticas" },
  };
  const command = new AuditCommand();
  await command.execute({
    services,
    text: "/audit",
    command: "/audit",
    args: "",
    message: {} as any,
    reply: async (text: string) => {
      sent.push(text);
      return true;
    },
  });
  assert.match(sent[0]!, /No hay sesiones activas/);
});
