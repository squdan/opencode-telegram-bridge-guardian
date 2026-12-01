/*
 * Pruebas del catálogo de sesiones por workspace.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import { listRecentRootSessions } from "../plugins/telegram-bridge-guardian/opencode/services/session-catalog.service.ts";

function makeServices() {
  const entries = [
    {
      id: "ses_current",
      title: "Actual",
      location: { directory: "/workspace/actual" },
      time: { created: 3 },
    },
    {
      id: "ses_other",
      title: "Otra",
      location: { directory: "/workspace/otro" },
      time: { created: 2 },
    },
    {
      id: "ses_sub",
      title: "Subagente",
      parentID: "ses_current",
      location: { directory: "/workspace/actual" },
      time: { created: 1 },
    },
  ];
  return {
    workspaceRoot: "/workspace/actual",
    ctx: { session: { list: async () => entries } },
    formatter: { sessionCreatedAt: (entry: any) => new Date(entry.time.created).toISOString() },
    knownRootSessions: new Map(),
    confirmedRootSessionIDs: new Set(),
  };
}

test("por defecto solo devuelve sesiones del workspace actual", async () => {
  const services: any = makeServices();
  const sessions = await listRecentRootSessions(services);
  assert.deepEqual(sessions.map((session) => session.sessionID), ["ses_current"]);
  assert.equal(sessions[0]!.insideWorkspace, true);
  assert.equal(sessions[0]!.workspaceLabel, "/workspace/actual");
});

test("la vista completa etiqueta las sesiones de otros workspaces", async () => {
  const services: any = makeServices();
  const sessions = await listRecentRootSessions(services, { scope: "all" });
  assert.deepEqual(
    sessions.map((session) => session.sessionID),
    ["ses_current", "ses_other"],
  );
  const other = sessions.find((session) => session.sessionID === "ses_other");
  assert.equal(other?.insideWorkspace, false);
  assert.equal(other?.workspaceLabel, "/workspace/otro");
});
