import { generateKeyPairSync } from "node:crypto";
import { forWorkspace, type Publish, type WorkspaceRepos, workspacesRepo } from "@zerocanvas/db";
import { createTestDb, insertTestUser, type TestDb } from "@zerocanvas/db/testing";
import { githubApp } from "@zerocanvas/integrations";
import { mockGitHub } from "@zerocanvas/integrations/testing";
import type { ProjectDocument } from "@zerocanvas/model";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type PublishDeps, runPublish } from "./publish.ts";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const stored = new Map<string, string>();
let t: TestDb;
let repos: WorkspaceRepos;
let projectId: string;
let revisionId: string;
let code: Record<string, string>;
let size: number | undefined;
let hub: ReturnType<typeof mockGitHub>;
let deps: PublishDeps;

beforeAll(async () => {
  t = await createTestDb();
  await insertTestUser(t.d1, { id: "ann", email: "ann@example.com" });
  const ws = await workspacesRepo(t.db).ensurePersonal({ userId: "ann", name: "Ann" });
  repos = forWorkspace(t.db, ws.id);
  const project = await repos.projects.create({
    name: "Site",
    framework: "astro",
    templateId: "blank",
    createdBy: "ann",
  });
  projectId = project.id;
  const revision = await repos.revisions.record({
    projectId,
    frontiers: [],
    snapshotKey: "snap.loro",
    authorKind: "user",
    authorIds: ["ann"],
    changeCount: 1,
    summary: null,
  });
  revisionId = revision?.id ?? "";
  stored.set(`ws/${ws.id}/snap.loro`, "snapshot");
  stored.set(`ws/${ws.id}/assets/a.png`, "pixels");
}, 60_000);
afterAll(() => t?.dispose());

beforeEach(async () => {
  code = { "package.json": "{}", "src/pages/index.astro": "<h1>Hi</h1>" };
  size = undefined;
  hub = mockGitHub();
  await repos.integrations.put("github", { encryptedToken: "sealed", meta: {} });
  deps = {
    repos,
    files: {
      async get(key) {
        const v = stored.get(key);
        const r = v === undefined ? null : new Response(v);
        return r && { arrayBuffer: () => r.arrayBuffer(), body: r.body as ReadableStream };
      },
      async head(key) {
        const v = stored.get(key);
        return v === undefined ? null : { size: size ?? v.length };
      },
      async put() {
        throw new Error("Publishing writes nothing to R2");
      },
    },
    openSnapshot: () => ({ pages: [] }) as unknown as ProjectDocument,
    compile: () => ({
      files: code,
      spans: [],
      css: {},
      assets: [{ assetId: "a", key: "assets/a.png", path: "public/images/a.png" }],
    }),
    github: githubApp({
      clientId: "a",
      clientSecret: "b",
      privateKey: privateKey.export({ type: "pkcs8", format: "pem" }) as string,
      slug: "zerocanvas",
      fetch: hub.fetch,
    }),
  };
});

async function publish(repo: { id: number }, change: Partial<Publish> = {}) {
  const run = await repos.publishes.start({
    projectId,
    provider: "github",
    target: { repo: { id: repo.id, installationId: 7 }, login: "octocat", branch: "main" },
    last: null,
    revisionId,
    acceptedHead: null,
    createdBy: "ann",
    ...change,
  });
  if ("busy" in run) throw new Error("busy");
  await runPublish(deps, run.runId);
  return (await repos.publishes.get(projectId, "github")) as Publish;
}

describe("publish job (GitHub)", () => {
  it("commits the code and images, then only what changed", async () => {
    const repo = hub.addRepo();
    const first = await publish(repo);
    expect(first.status).toBe("done");
    expect(hub.files(repo, "main")).toMatchObject({
      ...code,
      "public/images/a.png": "pixels",
    });
    code = { "package.json": "{}", "src/pages/new.astro": "<h1>New</h1>" };
    const second = await publish(repo, { last: first.last });
    expect(second.status).toBe("done");
    expect(Object.keys(hub.files(repo, "main"))).toEqual([
      "README.md",
      "package.json",
      "public/images/a.png",
      "src/pages/new.astro",
    ]);
  });

  it("stops when the branch moved, and builds on it once the user agrees", async () => {
    const repo = hub.addRepo();
    const head = hub.outsideCommit(repo, "main", { LICENSE: "MIT" });
    expect(await publish(repo)).toMatchObject({
      status: "failed",
      error: "BRANCH_MOVED",
      movedTo: head,
    });
    expect((await publish(repo, { acceptedHead: head })).status).toBe("done");
    expect(hub.files(repo, "main").LICENSE).toBe("MIT");
  });

  it("says what went wrong", async () => {
    const repo = hub.addRepo();
    const error = async (change?: Partial<Publish>) => (await publish(repo, change)).error;
    expect(await error({ revisionId: "gone" })).toBe("REVISION_MISSING");
    size = 60 * 1024 * 1024;
    expect(await error()).toBe("TOO_LARGE");
    size = undefined;
    repo.access.octocat = "read";
    expect(await error()).toBe("NO_ACCESS");
    await repos.integrations.remove("github");
    expect(await error()).toBe("DISCONNECTED");
    expect(repo.branches).toEqual({});
  });

  it("runs a message delivered twice once, and retries after a failure on our side", async () => {
    const repo = hub.addRepo();
    const works = deps.github;
    deps.github = null;
    await expect(publish(repo)).rejects.toThrow();
    const run = (await repos.publishes.get(projectId, "github")) as Publish;
    expect(run.status).toBe("queued");
    deps.github = works;
    await runPublish(deps, run.runId);
    await runPublish(deps, run.runId);
    expect(hub.log(repo, "main").filter((m) => m === "Publish from ZeroCanvas")).toHaveLength(1);
  });
});
