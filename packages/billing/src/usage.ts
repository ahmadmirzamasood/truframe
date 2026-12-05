/**
 * Usage meters and top-up packs (BILLING §3, P10-2). Meters warn at 80% and stop at 100%;
 * top-ups add to the monthly allowance of the period they're bought in.
 */
import { METRICS } from "./plans.ts";

/** Top-up packs (BILLING §3: "500 credits for $10, 10,000 MCP calls for $5"). Pro only. */
export const TOPUP_KEYS = ["topup-credits", "topup-mcp"] as const;
export type TopupKey = (typeof TOPUP_KEYS)[number];

export const TOPUPS: Readonly<
  Record<TopupKey, { metric: string; amount: number; label: string; price: string }>
> = {
  "topup-credits": {
    metric: METRICS.agentCredits,
    amount: 500,
    label: "500 agent credits",
    price: "$10",
  },
  "topup-mcp": {
    metric: METRICS.mcpCalls,
    amount: 10_000,
    label: "10,000 MCP calls",
    price: "$5",
  },
};

export const WARN_AT = 0.8;

export type UsageLevel = "ok" | "warn" | "full";

/** `warn` from 80% of the limit, `full` at 100%. An unlimited or zero limit never warns. */
export function usageLevel(used: number, limit: number): UsageLevel {
  if (!Number.isFinite(limit) || limit <= 0) return "ok";
  if (used >= limit) return "full";
  return used >= limit * WARN_AT ? "warn" : "ok";
}

/** First moment of the next usage period (UTC), when monthly counters start again. */
export function nextPeriodStart(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}
