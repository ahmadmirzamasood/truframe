import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, insertTestUser, type TestDb } from "../testing.ts";
import { AGENT_RUN_LEASE_MS, forWorkspace, workspacesRepo } from "./index.ts";

let t: TestDb;
let wsA: string;
let wsB: string;
beforeAll(async () => {
  t = await createTestDb();
  await insertTestUser(t.d1, { id: "a", email: "a@example.com" });
  await insertTestUser(t.d1, { id: "b", email: "b@example.com" });
  wsA = (await workspacesRepo(t.db).ensurePersonal({ userId: "a", name: "A" })).id;
  wsB = (await workspacesRepo(t.db).ensurePersonal({ userId: "b", name: "B" })).id;
});
afterAll(() => t.dispose());

describe("agentRunsRepo", () => {
  it("lets exactly `max` runs start at once, per workspace", async () => {
    const runs = forWorkspace(t.db, wsA).agentRuns;
    const now = new Date("2026-12-05T10:00:00Z");
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => runs.acquire(`run-${i}`, 3, now)),
    );
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(await runs.active(now)).toBe(3);
    expect(await forWorkspace(t.db, wsB).agentRuns.acquire("b-1", 1, now)).toBe(true);
    const held = results.findIndex(Boolean);
    await runs.release(`run-${held}`);
    expect(await runs.acquire("run-next", 3, now)).toBe(true);
    // Another workspace can't release A's run.
    await forWorkspace(t.db, wsB).agentRuns.release("run-next");
    expect(await runs.active(now)).toBe(3);
  });

  it("frees the slot of a run that never released it once its lease expires", async () => {
    const runs = forWorkspace(t.db, wsB).agentRuns;
    const now = new Date("2026-12-05T10:00:00Z");
    expect(await runs.acquire("b-2", 1, now)).toBe(false);
    const later = new Date(now.getTime() + AGENT_RUN_LEASE_MS + 1);
    expect(await runs.acquire("b-2", 1, later)).toBe(true);
  });
});
