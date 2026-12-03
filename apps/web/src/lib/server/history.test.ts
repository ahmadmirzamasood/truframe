import { forWorkspace, workspacesRepo } from "@zerocanvas/db";
import { createTestDb, insertTestUser, type TestDb } from "@zerocanvas/db/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./api", () => {
  class ApiFailure extends Error {
    constructor(
      readonly code: string,
      message: string,
      readonly status: number,
    ) {
      super(message);
    }
  }
  return { ApiFailure, notFound: () => new ApiFailure("NOT_FOUND", "not found", 404) };
});

const { listRevisions, nameRevision, revisionSnapshotKey } = await import("./history.ts");

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await insertTestUser(t.d1, { id: "ann", email: "ann@example.com", name: "Ann" });
  await insertTestUser(t.d1, { id: "eve", email: "eve@example.com", name: "Eve" });
}, 60_000);
afterAll(async () => {
  await t?.dispose();
});

describe("history", () => {
  it("lists revisions with author names and serves snapshots to the owner only (T1)", async () => {
    const annWs = await workspacesRepo(t.db).ensurePersonal({ userId: "ann", name: "Ann" });
    const eveWs = await workspacesRepo(t.db).ensurePersonal({ userId: "eve", name: "Eve" });
    const ann = forWorkspace(t.db, annWs.id);
    const eve = forWorkspace(t.db, eveWs.id);
    const p = await ann.projects.create({
      name: "P",
      framework: "nextjs",
      templateId: "blank",
      createdBy: "ann",
    });
    const base = {
      projectId: p.id,
      frontiers: [{ peer: "1", counter: 2 }],
      authorIds: ["ann"],
      changeCount: 3,
    };
    await ann.revisions.record({
      ...base,
      snapshotKey: `projects/${p.id}/snapshots/1.loro`,
      authorKind: "user",
      summary: null,
      now: new Date(1000),
    });
    const agent = await ann.revisions.record({
      ...base,
      snapshotKey: `projects/${p.id}/snapshots/2.loro`,
      authorKind: "agent",
      summary: "Add a hero",
      now: new Date(2000),
    });
    const { revisions } = await listRevisions(ann, "free", p.id);
    expect(revisions.map((r) => [r.authorKind, r.summary, r.authors[0]?.name])).toEqual([
      ["agent", "Add a hero", "Ann"],
      ["user", null, "Ann"],
    ]);
    expect(await revisionSnapshotKey(ann, p.id, agent?.id ?? "")).toBe(
      `ws/${annWs.id}/projects/${p.id}/snapshots/2.loro`,
    );
    await expect(listRevisions(eve, "free", p.id)).rejects.toMatchObject({ status: 404 });
    await expect(revisionSnapshotKey(eve, p.id, agent?.id ?? "")).rejects.toMatchObject({
      status: 404,
    });
    await expect(revisionSnapshotKey(ann, p.id, "nope")).rejects.toMatchObject({ status: 404 });

    // Named versions (P8-3): Free keeps 3 per project; the 4th is refused with a clear message.
    expect((await listRevisions(ann, "free", p.id)).limits).toEqual({
      historyDays: 7,
      namedVersions: 3,
    });
    expect((await listRevisions(ann, "pro", p.id)).limits).toEqual({
      historyDays: 365,
      namedVersions: null,
    });
    const ids: string[] = [];
    for (let i = 0; i < 4; i++)
      ids.push(
        (
          await ann.revisions.record({
            ...base,
            snapshotKey: `projects/${p.id}/snapshots/n${i}.loro`,
            authorKind: "user",
            summary: null,
            now: new Date(3000 + i),
          })
        )?.id ?? "",
      );
    for (const id of ids.slice(0, 3))
      expect(await nameRevision(ann, "free", "ann", p.id, id, "Sent to client")).toEqual({
        name: "Sent to client",
      });
    await expect(
      nameRevision(ann, "free", "ann", p.id, ids[3] ?? "", "One more"),
    ).rejects.toMatchObject({
      status: 403,
      code: "LIMIT_REACHED",
    });
    expect(await nameRevision(ann, "free", "ann", p.id, ids[0] ?? "", null)).toEqual({
      name: null,
    });
    expect(await nameRevision(ann, "free", "ann", p.id, ids[3] ?? "", "Now fits")).toEqual({
      name: "Now fits",
    });
    await expect(nameRevision(eve, "free", "eve", p.id, ids[3] ?? "", "x")).rejects.toMatchObject({
      status: 404,
    });
  });
});
