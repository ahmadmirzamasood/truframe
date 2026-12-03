import { forWorkspace, workspacesRepo } from "@zerocanvas/db";
import { createTestDb, insertTestUser, type TestDb } from "@zerocanvas/db/testing";
import { openSecret } from "@zerocanvas/integrations";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./api", () => ({
  ApiFailure: class ApiFailure extends Error {
    constructor(
      readonly code: string,
      message: string,
      readonly status: number,
    ) {
      super(message);
    }
  },
}));

const { anthropicKeyStatus, removeAnthropicKey, saveAnthropicKey } = await import(
  "./anthropic-key.ts"
);

const SECRET = "test-integrations-key-0123456789abcdef";
const KEY = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123";
let t: TestDb;
let repos: ReturnType<typeof forWorkspace>;

beforeAll(async () => {
  t = await createTestDb();
  await insertTestUser(t.d1, { id: "u1", email: "u1@example.com" });
  const ws = await workspacesRepo(t.db).ensurePersonal({ userId: "u1", name: "U1" });
  repos = forWorkspace(t.db, ws.id);
}, 60_000);

afterAll(async () => {
  await t?.dispose();
});

describe("BYO Anthropic key", () => {
  it("is Pro only", async () => {
    await expect(
      saveAnthropicKey({ repos, plan: "free", userId: "u1", secret: SECRET }, KEY),
    ).rejects.toMatchObject({
      code: "PLAN_REQUIRED",
      status: 403,
    });
    expect(await anthropicKeyStatus(repos, "free")).toEqual({
      configured: false,
      last4: null,
      allowed: false,
    });
  });

  it("stores the key sealed, returns only its last four characters, and audits", async () => {
    const status = await saveAnthropicKey(
      { repos, plan: "pro", userId: "u1", secret: SECRET },
      KEY,
    );
    expect(status).toEqual({ configured: true, last4: "0123", allowed: true });
    const row = await repos.integrations.get("anthropic");
    expect(row?.encryptedToken).not.toContain("abcdefghij");
    expect(
      await openSecret(row?.encryptedToken as string, SECRET, {
        workspaceId: repos.workspaceId,
        provider: "anthropic",
      }),
    ).toBe(KEY);
    expect(JSON.stringify(await anthropicKeyStatus(repos, "pro"))).not.toContain("abcdefghij");
    await removeAnthropicKey(repos, "u1", "pro");
    expect(await repos.integrations.get("anthropic")).toBeNull();
    const actions = (await repos.audit.list()).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(["integration.connect", "integration.disconnect"]),
    );
  });

  it("refuses things that aren't Anthropic keys", async () => {
    await expect(
      saveAnthropicKey({ repos, plan: "pro", userId: "u1", secret: SECRET }, "sk-proj-123"),
    ).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
  });
});

describe("usage.incrementWithinLimit", () => {
  it("never passes the limit", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        repos.usage.incrementWithinLimit("2026-11", "agent_credits", 1, 5),
      ),
    );
    expect(results.filter((r) => r !== null)).toHaveLength(5);
    expect(await repos.usage.get("2026-11", "agent_credits")).toBe(5);
    expect(await repos.usage.incrementWithinLimit("2026-11", "agent_credits", 9, 5)).toBeNull();
  });
});
