/*
 * Pruebas de la cabecera de la tarjeta de permiso con chat bidireccional.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { setLocale } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";
import { createTelegramNotificationPort } from "../plugins/telegram-bridge-guardian/telegram/adapters/notification.adapter.ts";
import { makeFakeChannel } from "./support/fake-channel.ts";

// Los textos de estas pruebas están en castellano.
setLocale("es", true);

// Se define antes de importar el módulo para que CONFIG lo lea.
process.env.TELEGRAM_ENABLE_TWO_WAY_CHAT = "true";
const { createPermissionManager } = await import(
  "../plugins/telegram-bridge-guardian/opencode/services/permission.service.ts"
);

function makeServices(workspace: string, sent: Array<{ text: string; markup?: any }>): any {
  return {
    workspaceRoot: workspace,
    projectName: "proyecto",
    currentGitBranch: "main",
    isTelegramReady: true,
    isShuttingDown: false,
    telegramBootstrapFailedPermanently: false,
    abortController: { signal: { aborted: false } },
    logger: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
    capturedToolInputsBySessionAndCall: new Map(),
    streamingToolInputBuffersBySessionAndCall: new Map(),
    pendingPermissionCardsByToken: new Map(),
    permissionCardTokenByRequest: new Map(),
    permissionCardTokenByGroupKey: new Map(),
    sessionStatesByID: new Map(),
    formatter: { header: (title: string) => `== ${title} ==` },
    sessionTree: { invalidatePermissionListCache: () => undefined },
    autoApproval: { isEnabled: () => false },
    llmAnalysis: { canAnalyze: () => false },
    sessionWorkspace: { isAllowed: async () => true },
    auditLog: { record: () => undefined },
    telegramClient: {
      sendMessage: async (text: string, markup?: any) => {
        sent.push({ text, markup });
        return true;
      },
    },
    notifications: createTelegramNotificationPort(),
    channel: makeFakeChannel(sent),
    displayAgent: (value: string) => value,
    getOrCreateSessionState: () => ({ sessionID: "ses_1" }),
    ctx: {
      session: { get: async () => ({ id: "ses_1", location: { directory: workspace } }) },
    },
  };
}

test("la tarjeta compacta no expone el ID y los detalles sí lo incluyen", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-header-"));
  const sent: Array<{ text: string; markup?: any }> = [];
  const services = makeServices(workspace, sent);
  try {
    const manager = createPermissionManager(services);
    await manager.announcePendingPermission(
      {
        requestID: "req_header",
        sessionID: "ses_1",
        action: "read",
        resources: ["README.md"],
        save: ["read:README.md"],
      },
      "ses_1",
    );
    const token = [...services.pendingPermissionCardsByToken.keys()][0];
    await manager.deliverPermissionCard(token);
    const card = sent.map((item) => item.text).join("\n");
    assert.match(card, /Permiso/);
    assert.match(card, /Recomendación/);
    assert.match(card, /Riesgo/);
    assert.match(card, /Leer archivos concretos/);
    assert.doesNotMatch(card, /README\.md/);
    assert.doesNotMatch(card, /ID Telegram/);
    assert.doesNotMatch(card, /Solicitudes incluidas/);
    assert.doesNotMatch(card, /La autoaprobación no aprobó automáticamente/);

    await manager.sendDetails(token);
    const details = sent[sent.length - 1]?.text || "";
    assert.match(details, /ID Telegram:/);
    assert.match(details, /Solicitudes incluidas: 1/);
    assert.doesNotMatch(details, /README\.md/);
    assert.ok(sent[sent.length - 1]?.markup?.inline_keyboard?.some((row: any[]) =>
      row.some((button) => /permcmd:/.test(button.callback_data)),
    ));
    manager.removePendingPermission(token);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});
