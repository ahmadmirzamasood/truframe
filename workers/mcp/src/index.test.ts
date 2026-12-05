import { describe, expect, it } from "vitest";
import { meterMcpCall, type UsageStore } from "./meter.ts";

function store(): UsageStore & { rows: Map<string, number> } {
  const rows = new Map<string, number>();
  return {
    rows,
    async incrementWithinLimit(period, metric, by, max) {
      const key = `${period}|${metric}`;
      const next = (rows.get(key) ?? 0) + by;
      if (next > max) return null;
      rows.set(key, next);
      return next;
    },
  };
}

describe("MCP metering", () => {
  it("rate-limits per client and minute (Free: 20)", async () => {
    const s = store();
    const now = new Date("2026-11-29T10:15:30Z");
    for (let i = 0; i < 20; i++)
      expect(
        (await meterMcpCall(s, { plan: "free", clientId: "a", tool: "get_project", now })).ok,
      ).toBe(true);
    const blocked = await meterMcpCall(s, {
      plan: "free",
      clientId: "a",
      tool: "get_project",
      now,
    });
    expect(blocked).toMatchObject({ ok: false, retryAfterSeconds: 30 });
    // Another client and the next minute have their own buckets.
    expect(
      (await meterMcpCall(s, { plan: "free", clientId: "b", tool: "get_project", now })).ok,
    ).toBe(true);
    const later = new Date("2026-11-29T10:16:01Z");
    expect(
      (await meterMcpCall(s, { plan: "free", clientId: "a", tool: "get_project", now: later })).ok,
    ).toBe(true);
  });

  it("counts screenshots as 5 calls on Free and 2 on Pro, and stops at the monthly quota", async () => {
    const s = store();
    const now = new Date("2026-11-29T10:15:00Z");
    expect(await meterMcpCall(s, { plan: "free", clientId: "a", tool: "screenshot", now })).toEqual(
      { ok: true, cost: 5 },
    );
    expect(await meterMcpCall(s, { plan: "pro", clientId: "a", tool: "screenshot", now })).toEqual({
      ok: true,
      cost: 2,
    });
    s.rows.set("2026-11|mcp_calls", 499);
    expect(
      (await meterMcpCall(s, { plan: "free", clientId: "c", tool: "get_project", now })).ok,
    ).toBe(true);
    const out = await meterMcpCall(s, { plan: "free", clientId: "c", tool: "get_project", now });
    expect(out).toMatchObject({ ok: false, message: expect.stringContaining("500 MCP calls") });
  });

  it("uses this month's top-ups once the plan's quota is used up", async () => {
    const s = store();
    const now = new Date("2026-12-05T10:15:00Z");
    const topups = {
      calls: 0,
      async topupTotal(period: string, metric: string) {
        this.calls++;
        return period === "2026-12" && metric === "mcp_calls" ? 10_000 : 0;
      },
    };
    const call = (clientId: string) =>
      meterMcpCall(s, { plan: "pro", clientId, tool: "get_project", now, topups });
    expect((await call("a")).ok).toBe(true);
    expect(topups.calls).toBe(0);
    s.rows.set("2026-12|mcp_calls", 20_000);
    expect((await call("b")).ok).toBe(true);
    expect(s.rows.get("2026-12|mcp_calls")).toBe(20_001);
    s.rows.set("2026-12|mcp_calls", 30_000);
    const out = await call("c");
    expect(out).toMatchObject({ ok: false, message: expect.stringContaining("30000 MCP calls") });
    expect(out).toMatchObject({ message: expect.stringContaining("top-ups included") });
  });
});
