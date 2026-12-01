/*
 * Localización de motivos comunes del analizador.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { localizeAnalysisReason } from "../plugins/telegram-bridge-guardian/shared/analysis-reasons.ts";
import { setLocale } from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";

test("traduce los motivos de ruta más comunes y conserva el resto", () => {
  setLocale("en", true);
  assert.equal(localizeAnalysisReason("lectura (src/a.ts)"), "reading (src/a.ts)");
  assert.equal(localizeAnalysisReason("escritura (build)"), "writing (build)");
  assert.equal(localizeAnalysisReason("borrado (dist)"), "deleting (dist)");
  assert.equal(localizeAnalysisReason("metadatos (a.txt)"), "metadata (a.txt)");
  assert.equal(
    localizeAnalysisReason("fuera del workspace (C:\\otro)"),
    "outside the workspace (C:\\otro)",
  );
  assert.equal(localizeAnalysisReason("ruta sensible (.env)"), "sensitive path (.env)");
  assert.equal(
    localizeAnalysisReason("define una variable de entorno (FOO)"),
    "environment variable (FOO)",
  );
  assert.equal(localizeAnalysisReason("motivo no mapeado"), "motivo no mapeado");

  setLocale("es", true);
  assert.equal(localizeAnalysisReason("lectura (src/a.ts)"), "lectura (src/a.ts)");
});
