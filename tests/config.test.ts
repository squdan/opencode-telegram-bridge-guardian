/*
 * Pruebas del resumen de configuración de /config.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createTelegramFormatting } from "../plugins/telegram-bridge-guardian/telegram/formatting.ts";
import { parseConfig } from "../plugins/telegram-bridge-guardian/shared/config.ts";
import { resetLocaleForTests } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";

resetLocaleForTests("es", true);

test("la configuración efectiva muestra los bloques principales y no secretos", () => {
  const services: any = {
    workspaceRoot: "/tmp/opencode/proyecto",
    safeRoots: ["/tmp/opencode/extra"],
    toolchainRoots: [],
    versionLabel: () => "2.4.3",
    autoApproval: {
      statusLabel: () => "desactivada",
      modelLabel: () => "modelo-de-prueba",
    },
    llmAnalysis: { canAnalyze: () => false },
  };
  const formatting = createTelegramFormatting(services, {
    getActiveSessionID: () => "",
    displayAgent: (value: string) => value,
  });
  const text = formatting.configStatusText();
  assert.match(text, /Configuración efectiva/);
  assert.match(text, /Idioma y entorno/);
  assert.match(text, /Notificaciones/);
  assert.match(text, /Chat y panel/);
  assert.match(text, /Permisos y autoaprobación/);
  assert.match(text, /Diagnóstico y soporte/);
  assert.match(text, /Informe de permisos:/);
  assert.match(text, /Confianza para unknown \(perfil amplio\): 85 %/);
  assert.match(text, /Registro de aplicación:/);
  assert.match(text, /Nivel de log: error/);
  assert.match(text, /adjunta los ficheros redactados/);
  assert.match(text, /Zona horaria:/);
  assert.doesNotMatch(text, /Zona horaria: no disponible/);
  assert.match(text, /Credenciales/);
  assert.match(text, /Token del bot:/);
  assert.doesNotMatch(text, /TELEGRAM_BOT_TOKEN=/);
  assert.doesNotMatch(text, /123456:/);
  assert.ok(text.length <= 3800, `configStatusText demasiado largo: ${text.length}`);
});

test("las autoaprobaciones no se notifican por defecto y se pueden activar", () => {
  assert.equal(parseConfig({} as any).NOTIFY_ON_AUTO_APPROVE, false);
  assert.equal(
    parseConfig({ GUARDIAN_NOTIFY_ON_AUTO_APPROVE: "true" } as any).NOTIFY_ON_AUTO_APPROVE,
    true,
  );
});
