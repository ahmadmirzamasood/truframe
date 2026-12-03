/**
 * Agent credits (BILLING §3). A turn reserves its first credit before the first model call
 * (atomically, within the plan's monthly limit), then pays the difference after every call as
 * the turn grows. Work already done is always charged; a turn that runs out stops before its
 * next model call. Turns on the user's own key (Pro) use no credits.
 */
import { METRICS, turnCredits } from "@zerocanvas/billing";
import type { Meter, Usage } from "./loop.ts";

export type CreditStore = {
  get(period: string, metric: string): Promise<number>;
  increment(period: string, metric: string, by?: number): Promise<number>;
  incrementWithinLimit(
    period: string,
    metric: string,
    by: number,
    max: number,
  ): Promise<number | null>;
};

export function creditMeter(store: CreditStore, period: string, limit: number): Meter {
  let charged = 0;
  let used = 0;
  return {
    async start() {
      const after = await store.incrementWithinLimit(period, METRICS.agentCredits, 1, limit);
      if (after === null)
        return `You've used all ${limit} agent credits this month. They reset next month.`;
      charged = 1;
      used = after;
      return null;
    },
    async charge(total: Usage) {
      const need = turnCredits(total);
      if (need > charged) {
        used = await store.increment(period, METRICS.agentCredits, need - charged);
        charged = need;
      }
      return { credits: charged, left: Math.max(0, limit - used), exhausted: used >= limit };
    },
  };
}

export const ownKeyMeter: Meter = {
  async start() {
    return null;
  },
  async charge() {
    return { credits: 0, left: null, exhausted: false };
  },
};
