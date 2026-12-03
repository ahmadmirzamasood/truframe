/**
 * P8-3 done-when: Free keeps 7 days of history plus 3 named versions; the job deletes the
 * rest with their snapshots, in every workspace and only there.
 */
import { forWorkspace, workspacesRepo } from "@zerocanvas/db";
import { createTestDb, insertTestUser, type TestDb } from "@zerocanvas/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compactHistory } from "./history.ts";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await insertTestUser(t.d1, { id: "ann", email: "ann@example.com" });
  await insertTestUser(t.d1, { id: "bo", email: "bo@example.com" });
}, 60_000);
afterAll(async () => {
  await t?.dispose();
});

const DAY = 86_400_000;

describe("history retention job", () => {
  it("keeps 7 days plus the 3 newest named versions per project on Free", async () => {
    const now = new Date(400 * DAY);
    const objects = new Set<string>();
    const store = {
      async delete(keys: string[]) {
        for (const k of keys) objects.delete(k);
      },
    };
    const setup = async (user: string) => {
      const ws = await workspacesRepo(t.db).ensurePersonal({ userId: user, name: user });
      const repos = forWorkspace(t.db, ws.id);
      const p = await repos.projects.create({
        name: "P",
        framework: "nextjs",
        templateId: "blank",
        createdBy: user,
      });
      const byAge = new Map<number, string>();
      for (const age of [60, 40, 30, 20, 15, 10, 8, 6, 3, 0]) {
        const key = `projects/${p.id}/snapshots/${age}.loro`;
        objects.add(`ws/${ws.id}/${key}`);
        const r = await repos.revisions.record({
          projectId: p.id,
          frontiers: [],
          snapshotKey: key,
          authorKind: "user",
          authorIds: [user],
          changeCount: 1,
          summary: null,
          now: new Date(now.getTime() - age * DAY),
        });
        byAge.set(age, r?.id ?? "");
      }
      // Four named versions, all old: the three named last are kept.
      for (const [i, age] of [60, 40, 30, 20].entries())
        await repos.revisions.name(
          p.id,
          byAge.get(age) ?? "",
          `v${i}`,
          user,
          10,
          new Date(now.getTime() + i),
        );
      return { ws, repos, p, byAge };
    };
    const ann = await setup("ann");
    const bo = await setup("bo");

    const result = await compactHistory(t.db, store, now);
    expect(result.workspaces).toBeGreaterThanOrEqual(2);
    for (const { ws, repos, p, byAge } of [ann, bo]) {
      const left = await repos.revisions.list(p.id, 100);
      const ages = [...byAge].filter(([, id]) => left.some((r) => r.id === id)).map(([a]) => a);
      // Within 7 days: 6, 3, 0. Named and kept: 40, 30, 20 (60 was named first, so it goes).
      expect(ages.sort((a, b) => a - b)).toEqual([0, 3, 6, 20, 30, 40]);
      expect(
        left
          .filter((r) => r.name)
          .map((r) => r.name)
          .sort(),
      ).toEqual(["v1", "v2", "v3"]);
      for (const age of [60, 15, 10, 8])
        expect(objects.has(`ws/${ws.id}/projects/${p.id}/snapshots/${age}.loro`)).toBe(false);
      for (const age of [40, 30, 20, 6, 3, 0])
        expect(objects.has(`ws/${ws.id}/projects/${p.id}/snapshots/${age}.loro`)).toBe(true);
    }
    expect(result.revisions).toBe(8);
    // Running again changes nothing.
    expect((await compactHistory(t.db, store, now)).revisions).toBe(0);
  });

  it("keeps rows when deleting the snapshots fails, so the next run retries", async () => {
    const ws = await workspacesRepo(t.db).ensurePersonal({ userId: "ann", name: "ann" });
    const repos = forWorkspace(t.db, ws.id);
    const p = await repos.projects.create({
      name: "Q",
      framework: "nextjs",
      templateId: "blank",
      createdBy: "ann",
    });
    await repos.revisions.record({
      projectId: p.id,
      frontiers: [],
      snapshotKey: `projects/${p.id}/snapshots/old.loro`,
      authorKind: "user",
      authorIds: ["ann"],
      changeCount: 1,
      summary: null,
      now: new Date(0),
    });
    const failing = {
      async delete() {
        throw new Error("R2 down");
      },
    };
    await expect(compactHistory(t.db, failing, new Date(400 * DAY))).rejects.toThrow("R2 down");
    expect(await repos.revisions.list(p.id)).toHaveLength(1);
  });
});
