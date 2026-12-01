/*
 * Pruebas de captura de solicitudes, duración y etiquetas de botones.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { extractInboxUserMessage } from "../plugins/telegram-bridge-guardian/opencode/payload.ts";
import { createRequestTracking } from "../plugins/telegram-bridge-guardian/opencode/services/request-tracking.service.ts";
import { formatDuration } from "../plugins/telegram-bridge-guardian/shared/time.ts";
import { truncatePlainText } from "../plugins/telegram-bridge-guardian/shared/text.ts";

test("extrae el texto del usuario desde session.inbox.enqueued", () => {
  const message = extractInboxUserMessage({
    inboxID: "msg_1",
    item: { type: "user", payload: { text: "  arregla el bug  " } },
  });
  assert.deepEqual(message, { inboxID: "msg_1", text: "arregla el bug" });
});

test("ignora entradas synthetic y text vacío", () => {
  assert.equal(
    extractInboxUserMessage({ item: { type: "synthetic", payload: { text: "x" } } }),
    null,
  );
  assert.equal(extractInboxUserMessage({ item: { type: "user", payload: { text: "  " } } }), null);
});

test("formatea duraciones de forma legible", () => {
  assert.equal(formatDuration(0), "0 s");
  assert.equal(formatDuration(61_000), "1 min 1 s");
  assert.equal(formatDuration(3_600_000), "1 h");
  assert.equal(formatDuration(90_000_000), "1 d 1 h");
});

test("trunca sin romper emojis", () => {
  assert.equal(truncatePlainText("😀😀😀", 2), "😀😀…");
  assert.equal(truncatePlainText("corto", 10), "corto");
});

test("el registro de solicitudes guarda, recupera y caduca", () => {
  const services: any = {
    startedRequestsByToken: new Map(),
    runsByRootSessionID: new Map(),
  };
  const tracking = createRequestTracking(services);
  const token = tracking.storeStartedRequest("ses_1", "Título", "texto", 1000);
  assert.match(token, /^[a-f0-9]{16}$/);
  const stored = tracking.getStartedRequest(token);
  assert.equal(stored?.sessionID, "ses_1");
  assert.equal(stored?.text, "texto");

  stored!.expiresAt = Date.now() - 1;
  assert.equal(tracking.getStartedRequest(token), undefined);
  assert.equal(services.startedRequestsByToken.size, 0);
});

test("el registro de solicitudes respeta el límite de entradas", () => {
  const services: any = {
    startedRequestsByToken: new Map(),
    runsByRootSessionID: new Map(),
  };
  const tracking = createRequestTracking(services);
  for (let index = 0; index < 25; index++) {
    tracking.storeStartedRequest(`ses_${index}`, `Título ${index}`, `texto ${index}`, 1000);
  }
  assert.ok(services.startedRequestsByToken.size <= 20);
});
