import { usagePeriod } from "@zerocanvas/billing";
import { forWorkspace, workspacesRepo } from "@zerocanvas/db";
import { createTestDb, insertTestUser, type TestDb } from "@zerocanvas/db/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  checkSpend,
  DEFAULT_THRESHOLDS,
  estimateUsd,
  type SpendSnapshot,
  watchSpend,
} from "./spend.ts";

const quiet: SpendSnapshot = {
  period: "2026-12",
  agentCredits: 100,
  mcpCalls: 1000,
  buildsToday: 10,
  buildsThisMonth: 50,
  topBuilder: { workspaceId: "ws", builds: 5 },
  storageBytes: 1024 ** 3,
};

describe("checkSpend", () => {
  it("is quiet under every threshold", () => {
    expect(estimateUsd(quiet)).toBe(10.02);
    expect(checkSpend(quiet)).toEqual([]);
  });

  it("names each threshold that is passed", () => {
    const loud = {
      ...quiet,
      agentCredits: 2000,
      buildsToday: 1500,
      topBuilder: { workspaceId: "ws-abuse", builds: 400 },
      storageBytes: 60 * 1024 ** 3,
    };
    const alerts = checkSpend(loud);
    expect(alerts.map((a) => a.kind)).toEqual(["monthly", "builds", "workspace-builds", "storage"]);
    expect(alerts[2]?.message).toContain("ws-abuse");
    expect(
      checkSpend(loud, {
        ...DEFAULT_THRESHOLDS,
        monthlyUsd: 1e9,
        dailyBuilds: 1e9,
        workspaceDailyBuilds: 1e9,
        storageGb: 1e9,
      }),
    ).toEqual([]);
  });
});

describe("watchSpend", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    await insertTestUser(t.d1, { id: "u1", email: "u1@example.com" });
  });
  afterAll(() => t.dispose());

  it("sums usage across workspaces and emails once a day", async () => {
    const ws = await workspacesRepo(t.db).ensurePersonal({ userId: "u1", name: "W" });
    const now = new Date("2026-12-05T03:17:00Z");
    await forWorkspace(t.db, ws.id).usage.increment(usagePeriod(now), "agent_credits", 1500);
    const kv = new Map<string, string>();
    const store = {
      get: async (k: string) => kv.get(k) ?? null,
      put: async (k: string, v: string) => void kv.set(k, v),
    };
    const send = vi.fn(async () => new Response("{}", { status: 200 }));
    const env = {
      RESEND_API_KEY: "re_test",
      EMAIL_FROM: "a@z.test",
      ZEROCANVAS_ALERT_EMAIL: "o@z.test",
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const first = await watchSpend(t.db, store, env, now, send as unknown as typeof fetch);
    expect(first.snapshot.agentCredits).toBe(1500);
    expect(first.alerts.map((a) => a.kind)).toEqual(["monthly"]);
    expect(first.emailed).toBe(true);
    const second = await watchSpend(t.db, store, env, now, send as unknown as typeof fetch);
    expect(second.emailed).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("[spend-alert] monthly"));
    warn.mockRestore();
  });
});
