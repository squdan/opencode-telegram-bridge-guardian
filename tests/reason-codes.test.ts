/*
 * Códigos estables de motivos y su localización.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  analyze,
  type ReasonCode,
} from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";
import {
  classifyReason,
  REASON_CODES,
} from "../plugins/telegram-bridge-guardian/command-analysis/analysis/reason-codes.ts";
import { localizeAnalysisReason } from "../plugins/telegram-bridge-guardian/shared/analysis-reasons.ts";
import {
  setLocale,
  t,
  type I18nKey,
} from "../plugins/telegram-bridge-guardian/shared/i18n/index.ts";

test("clasifica rutas, comandos desconocidos y capacidades", () => {
  assert.deepEqual(classifyReason("fs.read", "lectura (src/a.ts)", "src/a.ts"), {
    code: "path.read",
    params: { target: "src/a.ts", detail: "lectura (src/a.ts)" },
  });
  assert.equal(classifyReason("fs.write", "escritura (build)").code, "path.write");
  assert.equal(classifyReason("fs.delete", "borrado (dist)").code, "path.delete");
  assert.equal(classifyReason("fs.meta", "metadatos (a.txt)").code, "path.meta");
  assert.equal(classifyReason("unknown", "usa comodines de shell", "*.ts").code, "command.glob");
  assert.equal(classifyReason("unknown", "usa expansión dinámica", "$X").code, "command.dynamic");
  assert.equal(classifyReason("unknown", "comando no analizado (foo)").code, "command.unknown");
  assert.equal(
    classifyReason("unknown", "dialecto desconocido (nope)").code,
    "command.dialect",
  );
  assert.equal(classifyReason("unknown", "anidamiento de comandos demasiado profundo").code, "command.depth");
  assert.equal(classifyReason("tests", "ejecuta tests").code, "tests");
  assert.equal(classifyReason("secrets.read", "ruta sensible (.env)", ".env").code, "secrets.read");
  assert.equal(
    classifyReason("outside.workspace", "fuera del workspace (/tmp)", "/tmp").code,
    "outside.workspace",
  );
});

test("todos los códigos tienen traducción en español e inglés", () => {
  for (const code of REASON_CODES) {
    const key = `reason.${code}` as I18nKey;
    assert.notEqual(t(key, {}, "es"), key, `falta es: ${code}`);
    assert.notEqual(t(key, {}, "en"), key, `falta en: ${code}`);
  }
});

test("localiza por código y conserva el texto heredado", () => {
  setLocale("en", true);
  assert.equal(
    localizeAnalysisReason({
      code: "path.read",
      params: { target: "src/a.ts" },
      fallback: "lectura (src/a.ts)",
    }),
    "reading (src/a.ts)",
  );
  assert.equal(
    localizeAnalysisReason({ code: "path.read", fallback: "lectura (src/a.ts)" }),
    "reading (src/a.ts)",
  );
  assert.equal(localizeAnalysisReason("lectura (src/a.ts)"), "reading (src/a.ts)");
  assert.equal(localizeAnalysisReason("motivo no mapeado"), "motivo no mapeado");

  setLocale("es", true);
  assert.equal(
    localizeAnalysisReason({
      code: "path.read",
      params: { target: "src/a.ts" },
      fallback: "lectura (src/a.ts)",
    }),
    "lectura (src/a.ts)",
  );
});

test("el análisis adjunta códigos a los hallazgos y a la recomendación", () => {
  const result = analyze({
    action: "bash",
    command: "cat src/a.ts",
    resources: [],
    workspaceRoot: "/tmp/opencode/guardian-workspace",
    platform: "linux",
    shell: "bash",
  });
  assert.ok(result.findings.length > 0);
  for (const finding of result.findings) {
    assert.ok(finding.code, finding.reason);
    assert.ok((REASON_CODES as readonly ReasonCode[]).includes(finding.code));
  }
  assert.ok(result.reasonCodes.length > 0);
  assert.equal(result.recommendation.signalCodes.length, result.recommendation.signals.length);
  assert.ok((REASON_CODES as readonly ReasonCode[]).includes(result.recommendation.code));
});
