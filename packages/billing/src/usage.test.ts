import { describe, expect, it } from "vitest";
import { METRICS, UNLIMITED } from "./plans.ts";
import { nextPeriodStart, TOPUPS, usageLevel } from "./usage.ts";

describe("usageLevel", () => {
  it("warns from 80% and is full at 100%", () => {
    expect(usageLevel(0, 30)).toBe("ok");
    expect(usageLevel(23, 30)).toBe("ok");
    expect(usageLevel(24, 30)).toBe("warn");
    expect(usageLevel(29, 30)).toBe("warn");
    expect(usageLevel(30, 30)).toBe("full");
    expect(usageLevel(31, 30)).toBe("full");
  });

  it("never warns for an unlimited or zero limit", () => {
    expect(usageLevel(1e9, UNLIMITED)).toBe("ok");
    expect(usageLevel(5, 0)).toBe("ok");
  });
});

describe("top-ups", () => {
  it("match BILLING §3", () => {
    expect(TOPUPS["topup-credits"]).toMatchObject({ metric: METRICS.agentCredits, amount: 500 });
    expect(TOPUPS["topup-mcp"]).toMatchObject({ metric: METRICS.mcpCalls, amount: 10_000 });
  });
});

describe("nextPeriodStart", () => {
  it("is the first of next month, across years", () => {
    expect(nextPeriodStart(new Date("2026-12-05T10:00:00Z")).toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
    expect(nextPeriodStart(new Date("2026-02-28T23:59:00Z")).toISOString()).toBe(
      "2026-03-01T00:00:00.000Z",
    );
  });
});
