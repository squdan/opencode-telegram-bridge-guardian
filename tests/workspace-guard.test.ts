/*
 * Pruebas del aislamiento de sesiones por workspace.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createSessionWorkspaceGuard } from "../plugins/telegram-bridge-guardian/opencode/services/session-workspace.service.ts";

function makeServices(options: {
  directory?: string;
  fetched?: boolean;
  sessionGet?: () => Promise<any>;
}): any {
  const states = new Map<string, any>();
  if (options.directory !== undefined) {
    states.set("ses_1", {
      directory: options.directory,
      infoFetchedAt: options.fetched === false ? 0 : Date.now(),
    });
  }
  return {
    workspaceRoot: "/tmp/guardian-workspace",
    sessionStatesByID: states,
    logger: { warn: () => undefined, info: () => undefined, error: () => undefined, debug: () => undefined },
    ctx: {
      session: {
        get: options.sessionGet || (async () => ({ id: "ses_1", location: { directory: "/tmp/guardian-workspace" } })),
      },
    },
  };
}

test("permite sesiones dentro del workspace y rechaza las de otro", async () => {
  const inside = createSessionWorkspaceGuard(
    makeServices({ directory: "/tmp/guardian-workspace/sub" }),
  );
  assert.equal(await inside.isAllowed("ses_1"), true);

  const outside = createSessionWorkspaceGuard(
    makeServices({ directory: "/tmp/otro-proyecto" }),
  );
  assert.equal(await outside.isAllowed("ses_1"), false);
});

test("consulta OpenCode cuando no hay información fiable en el estado", async () => {
  const guard = createSessionWorkspaceGuard(
    makeServices({
      directory: "/tmp/guardian-workspace",
      fetched: false,
      sessionGet: async () => ({ id: "ses_1", location: { directory: "/tmp/otro-proyecto" } }),
    }),
  );
  assert.equal(await guard.isAllowed("ses_1"), false);
});

test("si la consulta falla y no hay datos, no bloquea notificaciones", async () => {
  const guard = createSessionWorkspaceGuard(
    makeServices({
      sessionGet: async () => {
        throw new Error("api caída");
      },
    }),
  );
  assert.equal(await guard.isAllowed("ses_1"), true);
});

test("forget fuerza una nueva comprobación", async () => {
  let calls = 0;
  const guard = createSessionWorkspaceGuard(
    makeServices({
      sessionGet: async () => {
        calls += 1;
        return { id: "ses_1", location: { directory: "/tmp/otro-proyecto" } };
      },
    }),
  );
  assert.equal(await guard.isAllowed("ses_1"), false);
  assert.equal(await guard.isAllowed("ses_1"), false);
  const afterCache = calls;
  guard.forget("ses_1");
  assert.equal(await guard.isAllowed("ses_1"), false);
  assert.equal(calls, afterCache + 1);
});
