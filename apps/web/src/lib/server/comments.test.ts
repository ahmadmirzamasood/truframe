import { forWorkspace, workspacesRepo } from "@zerocanvas/db";
import { createTestDb, insertTestUser, type TestDb } from "@zerocanvas/db/testing";
import type { EmailMessage } from "@zerocanvas/emails";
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

const { createThread, deleteComment, editComment, listComments, replyToThread, setThreadResolved } =
  await import("./comments.ts");

let t: TestDb;
let repos: ReturnType<typeof forWorkspace>;
let other: ReturnType<typeof forWorkspace>;
let projectId: string;
const ann = { id: "ann", name: "Ann" };
const bo = { id: "bo", name: "Bo" };
const sent: EmailMessage[] = [];
const notifier = {
  appUrl: "http://localhost:3000",
  send: async (m: EmailMessage) => {
    sent.push(m);
  },
};
const anchor = {
  pageId: "home",
  nodeId: "hero",
  breakpoint: "desktop" as const,
  x: 0.5,
  y: 0.5,
};

beforeAll(async () => {
  t = await createTestDb();
  await insertTestUser(t.d1, { id: "ann", email: "ann@example.com", name: "Ann" });
  await insertTestUser(t.d1, { id: "bo", email: "bo@example.com", name: "Bo" });
  await insertTestUser(t.d1, { id: "eve", email: "eve@example.com", name: "Eve" });
  const ws = await workspacesRepo(t.db).ensurePersonal({ userId: "ann", name: "Ann" });
  const eve = await workspacesRepo(t.db).ensurePersonal({ userId: "eve", name: "Eve" });
  repos = forWorkspace(t.db, ws.id);
  other = forWorkspace(t.db, eve.id);
  // A second member, the way teams will add one (no API for that yet).
  await t.d1
    .prepare(
      "insert into workspace_members (workspace_id, user_id, role, created_at) values (?, 'bo', 'editor', 0)",
    )
    .bind(ws.id)
    .run();
  projectId = (
    await repos.projects.create({
      name: "Bakery",
      framework: "nextjs",
      templateId: "blank",
      createdBy: "ann",
    })
  ).id;
}, 60_000);

afterAll(async () => {
  await t?.dispose();
});

describe("comments", () => {
  it("emails mentioned members only, never the author, and ignores unknown mentions", async () => {
    sent.length = 0;
    const { thread } = await createThread(
      repos,
      ann,
      projectId,
      { ...anchor, body: "@Bo look at this", mentions: ["bo", "eve", "ann", "bo"] },
      notifier,
    );
    expect(thread.comments[0]?.mentions).toEqual(["bo", "ann"]);
    expect(sent.map((m) => m.to)).toEqual(["bo@example.com"]);
    expect(sent[0]?.subject).toBe("Ann mentioned you on Bakery");
    expect(sent[0]?.text).toContain(`http://localhost:3000/p/${projectId}?comment=${thread.id}`);

    sent.length = 0;
    await replyToThread(repos, bo, projectId, thread.id, { body: "On it", mentions: [] }, notifier);
    expect(sent.map((m) => [m.to, m.subject])).toEqual([
      ["ann@example.com", "Bo replied in a thread on Bakery"],
    ]);
  });

  it("keeps the comment when an email fails", async () => {
    const failing = {
      ...notifier,
      send: async () => {
        throw new Error("Resend is down");
      },
    };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { thread } = await createThread(
      repos,
      ann,
      projectId,
      { ...anchor, body: "Still saved", mentions: ["bo"] },
      failing,
    );
    expect(thread.comments).toHaveLength(1);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("bo@example.com");
    spy.mockRestore();
  });

  it("lists threads with members, resolves, edits and deletes own comments only", async () => {
    const { thread } = await createThread(
      repos,
      ann,
      projectId,
      { ...anchor, body: "Mine", mentions: [] },
      null,
    );
    const list = await listComments(repos, projectId);
    expect(list.members.map((m) => m.id).sort()).toEqual(["ann", "bo"]);
    expect(list.threads.some((x) => x.id === thread.id)).toBe(true);
    const cid = thread.comments[0]?.id ?? "";
    await expect(
      editComment(repos, bo, projectId, thread.id, cid, { body: "x", mentions: [] }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(deleteComment(repos, bo, projectId, thread.id, cid)).rejects.toMatchObject({
      status: 404,
    });
    expect((await setThreadResolved(repos, bo, projectId, thread.id, true)).resolvedBy).toBe("bo");
    expect(
      (await editComment(repos, ann, projectId, thread.id, cid, { body: "Edited", mentions: [] }))
        .comment.body,
    ).toBe("Edited");
    expect(await deleteComment(repos, ann, projectId, thread.id, cid)).toEqual({
      threadId: thread.id,
      threadRemoved: true,
    });
  });

  it("answers 404 for another workspace's project and threads (T1)", async () => {
    const { thread } = await createThread(
      repos,
      ann,
      projectId,
      { ...anchor, body: "Private", mentions: [] },
      null,
    );
    const eve = { id: "eve", name: "Eve" };
    await expect(listComments(other, projectId)).rejects.toMatchObject({ status: 404 });
    await expect(
      createThread(other, eve, projectId, { ...anchor, body: "x", mentions: [] }, null),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      replyToThread(other, eve, projectId, thread.id, { body: "x", mentions: [] }, null),
    ).rejects.toMatchObject({ status: 404 });
    await expect(setThreadResolved(other, eve, projectId, thread.id, true)).rejects.toMatchObject({
      status: 404,
    });
  });
});
