import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { workspaceMembers } from "../schema/index.ts";
import { createTestDb, insertTestUser, type TestDb } from "../testing.ts";
import { forWorkspace, type NewThread, workspacesRepo } from "./index.ts";

let t: TestDb;
let wsA: string;
let wsB: string;
let projectA: string;
let projectB: string;

const thread = (projectId: string, body = "Make this bigger"): NewThread => ({
  projectId,
  pageId: "home",
  nodeId: "hero",
  breakpoint: "desktop",
  x: 0.25,
  y: 0.5,
  author: { id: "user-a", name: "Ann" },
  body,
  mentions: [],
});

beforeAll(async () => {
  t = await createTestDb();
  await insertTestUser(t.d1, { id: "user-a", email: "a@example.com" });
  await insertTestUser(t.d1, { id: "user-b", email: "b@example.com" });
  await insertTestUser(t.d1, { id: "user-c", email: "c@example.com" });
  wsA = (await workspacesRepo(t.db).ensurePersonal({ userId: "user-a", name: "A" })).id;
  wsB = (await workspacesRepo(t.db).ensurePersonal({ userId: "user-b", name: "B" })).id;
  await t.db
    .insert(workspaceMembers)
    .values({ workspaceId: wsA, userId: "user-c", role: "editor", createdAt: new Date() });
  const create = (ws: string, by: string) =>
    forWorkspace(t.db, ws).projects.create({
      name: "Site",
      framework: "nextjs",
      templateId: "blank",
      createdBy: by,
    });
  projectA = (await create(wsA, "user-a")).id;
  projectB = (await create(wsB, "user-b")).id;
});
afterAll(() => t.dispose());

describe("commentsRepo", () => {
  it("creates threads with replies, in order, newest thread first", async () => {
    const repo = forWorkspace(t.db, wsA).comments;
    const first = await repo.create(thread(projectA, "First"), new Date(1000));
    const second = await repo.create(thread(projectA, "Second"), new Date(2000));
    if (!first || !second) throw new Error("expected threads");
    const reply = await repo.reply(
      first.id,
      {
        projectId: projectA,
        author: { id: "user-c", name: "Cy" },
        body: "Agreed",
        mentions: ["user-a"],
      },
      new Date(3000),
    );
    expect(reply?.mentions).toEqual(["user-a"]);
    const list = await repo.list(projectA);
    // The reply bumped the first thread.
    expect(list.map((x) => x.comments[0]?.body)).toEqual(["First", "Second"]);
    expect(list[0]?.comments.map((c) => c.body)).toEqual(["First", "Agreed"]);
    expect(list[0]).toMatchObject({ nodeId: "hero", breakpoint: "desktop", x: 0.25, y: 0.5 });
  });

  it("resolves and reopens; open lists skip resolved threads", async () => {
    const repo = forWorkspace(t.db, wsA).comments;
    const th = await repo.create(thread(projectA, "Resolve me"));
    if (!th) throw new Error("expected a thread");
    expect((await repo.setResolved(projectA, th.id, "user-a"))?.resolvedBy).toBe("user-a");
    expect((await repo.list(projectA, { open: true })).some((x) => x.id === th.id)).toBe(false);
    expect((await repo.setResolved(projectA, th.id, null))?.resolvedAt).toBeNull();
    expect((await repo.list(projectA, { open: true })).some((x) => x.id === th.id)).toBe(true);
  });

  it("lets only the author edit or delete, and drops an emptied thread", async () => {
    const repo = forWorkspace(t.db, wsA).comments;
    const th = await repo.create(thread(projectA, "Mine"));
    const id = th?.comments[0]?.id ?? "";
    expect(await repo.edit(id, "user-c", { body: "Hijack", mentions: [] })).toBeNull();
    expect(
      (await repo.edit(id, "user-a", { body: "Edited", mentions: [] }))?.editedAt,
    ).not.toBeNull();
    expect(await repo.remove(id, "user-c")).toBeNull();
    expect(await repo.remove(id, "user-a")).toEqual({ threadId: th?.id, threadRemoved: true });
    expect(await repo.get(th?.id ?? "")).toBeNull();
  });

  it("lists the workspace's members for mentions", async () => {
    const ids = (await forWorkspace(t.db, wsA).comments.members()).map((m) => m.id).sort();
    expect(ids).toEqual(["user-a", "user-c"]);
    expect((await forWorkspace(t.db, wsB).comments.members()).map((m) => m.id)).toEqual(["user-b"]);
  });

  it("keeps tenants apart (T1)", async () => {
    const a = forWorkspace(t.db, wsA).comments;
    const b = forWorkspace(t.db, wsB).comments;
    // B can't start a thread on A's project, read, reply to, resolve, edit or delete A's.
    expect(await b.create(thread(projectA))).toBeNull();
    const th = await a.create(thread(projectA, "Private"));
    if (!th) throw new Error("expected a thread");
    expect(await b.list(projectA)).toEqual([]);
    expect(await b.get(th.id)).toBeNull();
    const asB = {
      projectId: projectA,
      author: { id: "user-b", name: "B" },
      body: "x",
      mentions: [],
    };
    expect(await b.reply(th.id, asB)).toBeNull();
    // Even naming B's own project with A's thread id fails.
    expect(await b.reply(th.id, { ...asB, projectId: projectB })).toBeNull();
    expect(await b.setResolved(projectA, th.id, "user-b")).toBeNull();
    const cid = th.comments[0]?.id ?? "";
    expect(await b.edit(cid, "user-a", { body: "x", mentions: [] })).toBeNull();
    expect(await b.remove(cid, "user-a")).toBeNull();
    expect((await a.get(th.id))?.comments[0]?.body).toBe("Private");
    // A reply must name the thread's own project.
    const asA = {
      projectId: projectB,
      author: { id: "user-a", name: "Ann" },
      body: "x",
      mentions: [],
    };
    expect(await a.reply(th.id, asA)).toBeNull();
  });

  it("refuses comments on deleted projects", async () => {
    const repos = forWorkspace(t.db, wsA);
    const p = await repos.projects.create({
      name: "Gone",
      framework: "nextjs",
      templateId: "blank",
      createdBy: "user-a",
    });
    await repos.projects.softDelete(p.id);
    expect(await repos.comments.create(thread(p.id))).toBeNull();
  });
});
