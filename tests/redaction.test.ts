/*
 * Pruebas de redacción de secretos y de su coste con entradas grandes.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { redactSecrets } from "../plugins/telegram-bridge-guardian/shared/redaction.ts";

test("redacta tokens de Telegram, GitHub y claves de API", () => {
  const input = [
    "token=123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghi",
    "ghp_abcdefghijklmnopqrstuvwxyz012345",
    "sk-proj-abcdefghijklmnopqrstuvwxyz012345",
    "Authorization: Bearer abc.def.ghi",
  ].join("\n");
  const output = redactSecrets(input);
  assert.match(output, /\[TELEGRAM_BOT_TOKEN\]/);
  assert.match(output, /\[GITHUB_TOKEN\]/);
  assert.match(output, /\[API_KEY\]/);
  assert.match(output, /Bearer \[REDACTED\]/);
});

test("redacta el token de Telegram embebido en la URL de la Bot API", () => {
  const synthetic =
    "https://api.telegram.org/bot123456:FAKE_TOKEN_abcdefghijklmnopqrstuvwxyz/getMe";
  const output = redactSecrets(synthetic);
  assert.doesNotMatch(output, /FAKE_TOKEN/);
  assert.match(output, /\[TELEGRAM_BOT_TOKEN\]/);
});

test("redacta asignaciones y JSON con claves sensibles", () => {
  const input = 'password = "hunter2"\n{"api_key":"secreto-largo","note":"visible"}';
  const output = redactSecrets(input);
  assert.doesNotMatch(output, /hunter2/);
  assert.doesNotMatch(output, /secreto-largo/);
  assert.match(output, /visible/);
});

test("redacta bloques de clave privada completos", () => {
  const input =
    "antes\n-----BEGIN RSA PRIVATE KEY-----\nMIIE...\n-----END RSA PRIVATE KEY-----\ndespues";
  const output = redactSecrets(input);
  assert.match(output, /\[PRIVATE_KEY_REDACTED\]/);
  assert.doesNotMatch(output, /MIIE/);
  assert.match(output, /antes/);
  assert.match(output, /despues/);
});

test("no altera texto normal", () => {
  const input = "El total es 10 y la sesión ses_123 continúa.";
  assert.equal(redactSecrets(input), input);
});

test("mantiene un coste acotado con 100 KB de asignaciones", () => {
  const block = 'password="secreto-que-no-debe-salir"\n';
  const input = block.repeat(Math.ceil(100_000 / block.length));
  const started = Date.now();
  const output = redactSecrets(input);
  const elapsed = Date.now() - started;
  assert.doesNotMatch(output, /secreto-que-no-debe-salir/);
  assert.ok(elapsed < 5000, `redacción demasiado lenta: ${elapsed} ms`);
});
