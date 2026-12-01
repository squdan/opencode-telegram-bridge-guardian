/*
 * Pruebas del registro opcional en fichero.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  applicationLogDirectory,
  applicationLogFilePath,
  configureFileLogging,
  createLogger,
  resetFileLoggingForTests,
  runWithLogContext,
} from "../plugins/telegram-bridge-guardian/shared/logger.ts";
import { resetConfig } from "../plugins/telegram-bridge-guardian/shared/config.ts";

test("sin GUARDIAN_LOG_DIR no se escribe ningún fichero", () => {
  resetConfig({} as any);
  resetFileLoggingForTests();
  configureFileLogging("/tmp");
  const logger = createLogger("test");
  logger.error("mensaje sin fichero");
  assert.equal(applicationLogDirectory(), "");
  assert.equal(applicationLogFilePath(), "");
});

test("el nivel por defecto es error y redacta secretos", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-log-"));
  const logDirectory = path.join(directory, "logs");
  try {
    resetConfig({ GUARDIAN_LOG_DIR: logDirectory } as any);
    resetFileLoggingForTests();
    configureFileLogging(directory);
    const logger = createLogger("test");
    logger.debug("nivel debug oculto");
    logger.info("mensaje informativo oculto");
    logger.warn("aviso oculto");
    logger.error("solicitud con password=hunter2");
    const file = applicationLogFilePath();
    assert.ok(file && file.startsWith(logDirectory));
    const content = fs.readFileSync(file, "utf8");
    assert.match(content, /ERROR/);
    assert.match(content, /solicitud con/);
    assert.doesNotMatch(content, /hunter2/);
    assert.doesNotMatch(content, /nivel debug oculto/);
    assert.doesNotMatch(content, /mensaje informativo oculto/);
    assert.doesNotMatch(content, /aviso oculto/);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  } finally {
    resetConfig({} as any);
    resetFileLoggingForTests();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("redacta un token de Telegram dentro del campo path de un Error", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-log-error-"));
  try {
    resetConfig({ GUARDIAN_LOG_DIR: directory } as any);
    resetFileLoggingForTests();
    configureFileLogging(directory);
    const logger = createLogger("test");
    const error = Object.assign(new Error("fallo de red"), {
      path: "https://api.telegram.org/bot123456:FAKE_TOKEN_abcdefghijklmnopqrstuvwxyz/getMe",
    });
    logger.error("no se pudo validar el bot", error);
    const content = fs.readFileSync(applicationLogFilePath(), "utf8");
    assert.doesNotMatch(content, /FAKE_TOKEN/);
    assert.match(content, /\[TELEGRAM_BOT_TOKEN\]/);
  } finally {
    resetConfig({} as any);
    resetFileLoggingForTests();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("una ruta relativa se resuelve contra el workspace", () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-log-workspace-"));
  try {
    resetConfig({ GUARDIAN_LOG_DIR: "logs" } as any);
    resetFileLoggingForTests();
    configureFileLogging(workspace);
    assert.equal(applicationLogDirectory(), path.join(workspace, "logs"));
    assert.equal(
      applicationLogFilePath({ sessionID: "ses_1", requestID: "req_1" }),
      path.join(workspace, "logs", "telegram-bridge-ses_1-req_1.log"),
    );
  } finally {
    resetConfig({} as any);
    resetFileLoggingForTests();
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("cada solicitud escribe en su propio fichero sin mezclar líneas", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-log-context-"));
  try {
    resetConfig({ GUARDIAN_LOG_DIR: directory } as any);
    resetFileLoggingForTests();
    configureFileLogging(directory);
    const logger = createLogger("test");
    await Promise.all([
      runWithLogContext({ sessionID: "ses_1", requestID: "req_1" }, async () => {
        logger.error("error de la primera solicitud");
        await new Promise((resolve) => setTimeout(resolve, 5));
        logger.error("segundo error de la primera solicitud");
      }),
      runWithLogContext({ sessionID: "ses_1", requestID: "req_2" }, async () => {
        logger.error("error de la segunda solicitud");
        await new Promise((resolve) => setTimeout(resolve, 1));
        logger.error("segundo error de la segunda solicitud");
      }),
    ]);
    const first = fs.readFileSync(
      applicationLogFilePath({ sessionID: "ses_1", requestID: "req_1" }),
      "utf8",
    );
    const second = fs.readFileSync(
      applicationLogFilePath({ sessionID: "ses_1", requestID: "req_2" }),
      "utf8",
    );
    assert.match(first, /primera solicitud/);
    assert.doesNotMatch(first, /segunda solicitud/);
    assert.match(second, /segunda solicitud/);
    assert.doesNotMatch(second, /primera solicitud/);
  } finally {
    resetConfig({} as any);
    resetFileLoggingForTests();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("los segmentos de contexto no pueden escapar del directorio de logs", () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-log-safe-"));
  try {
    resetConfig({ GUARDIAN_LOG_DIR: "logs" } as any);
    resetFileLoggingForTests();
    configureFileLogging(workspace);
    const file = applicationLogFilePath({
      sessionID: "../../ses_1",
      requestID: "req/../../2",
    });
    assert.equal(path.dirname(file), path.join(workspace, "logs"));
    assert.match(path.basename(file), /^telegram-bridge-[A-Za-z0-9._-]+\.log$/);
  } finally {
    resetConfig({} as any);
    resetFileLoggingForTests();
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});
