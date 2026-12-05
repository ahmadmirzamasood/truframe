/**
 * Plan limits: the one config every feature reads (docs/product/BILLING.md §2–§3).
 * Numbers are the BILLING.md proposal; changing them is an owner decision. Enforcement is
 * server-side only (`assertWithinLimit`, or atomic checks in the repos that take a limit).
 */

export const UNLIMITED = Number.POSITIVE_INFINITY;

const MB = 1024 * 1024;
const GB = 1024 * MB;

export type PlanId = "free" | "pro";

export type PlanLimits = {
  /** Active (not deleted) projects per workspace. */
  projects: number;
  pagesPerProject: number;
  activeTempLinks: number;
  tempLinkMaxDays: number;
  /** Projects published to Vercel. */
  vercelProjects: number;
  assetStorageBytes: number;
  assetFiles: number;
  assetFileBytes: number;
  agentCreditsPerMonth: number;
  agentToolCallsPerTurn: number;
  concurrentAgentRuns: number;
  mcpCallsPerMonth: number;
  mcpCallsPerMinute: number;
  mcpClients: number;
  /** MCP calls a screenshot counts as (BILLING §3: screenshots are expensive). */
  mcpScreenshotCost: number;
  customSkills: number;
  historyDays: number;
  namedVersions: number;
  imageExportMaxScale: number;
};

export type PlanFeatures = {
  codeCopy: boolean;
  codeExport: boolean;
  githubPush: boolean;
  clientReview: boolean;
  tempLinkPassword: boolean;
  byoAnthropicKey: boolean;
  /** "Made with ZeroCanvas" badge on temp links and Vercel deploys. */
  badge: boolean;
};

export type Plan = { id: PlanId; name: string; limits: PlanLimits; features: PlanFeatures };

export const PLANS: Readonly<Record<PlanId, Plan>> = {
  free: {
    id: "free",
    name: "Free",
    limits: {
      projects: 3,
      pagesPerProject: 5,
      activeTempLinks: 1,
      tempLinkMaxDays: 7,
      vercelProjects: 1,
      assetStorageBytes: 250 * MB,
      assetFiles: 100,
      assetFileBytes: 5 * MB,
      agentCreditsPerMonth: 30,
      agentToolCallsPerTurn: 25,
      concurrentAgentRuns: 1,
      mcpCallsPerMonth: 500,
      mcpCallsPerMinute: 20,
      mcpClients: 1,
      mcpScreenshotCost: 5,
      customSkills: 0,
      historyDays: 7,
      namedVersions: 3,
      imageExportMaxScale: 2,
    },
    features: {
      codeCopy: false,
      codeExport: false,
      githubPush: false,
      clientReview: false,
      tempLinkPassword: false,
      byoAnthropicKey: false,
      badge: true,
    },
  },
  pro: {
    id: "pro",
    name: "Pro",
    limits: {
      projects: UNLIMITED,
      pagesPerProject: 150,
      activeTempLinks: 25,
      tempLinkMaxDays: 90,
      vercelProjects: UNLIMITED,
      assetStorageBytes: 25 * GB,
      assetFiles: 10_000,
      assetFileBytes: 50 * MB,
      agentCreditsPerMonth: 1_500,
      agentToolCallsPerTurn: 100,
      concurrentAgentRuns: 3,
      mcpCallsPerMonth: 20_000,
      mcpCallsPerMinute: 120,
      mcpClients: 10,
      mcpScreenshotCost: 2,
      customSkills: 50,
      historyDays: 365,
      namedVersions: UNLIMITED,
      imageExportMaxScale: 4,
    },
    features: {
      codeCopy: true,
      codeExport: true,
      githubPush: true,
      clientReview: true,
      tempLinkPassword: true,
      byoAnthropicKey: true,
      badge: false,
    },
  },
};

export type LimitKey = keyof PlanLimits;
export type FeatureKey = keyof PlanFeatures;

export function featureFor(plan: PlanId, key: FeatureKey): boolean {
  return PLANS[plan].features[key];
}

/** What a plan allows with generated code in Code View (P6-4). */
export function codeAccess(plan: PlanId): { copy: boolean; export: boolean; githubPush: boolean } {
  const f = PLANS[plan].features;
  return { copy: f.codeCopy, export: f.codeExport, githubPush: f.githubPush };
}

export function limitFor(plan: PlanId, key: LimitKey): number {
  return PLANS[plan].limits[key];
}

/** Human copy for a limit, used in errors ("3 projects"). */
const LIMIT_NOUN: Partial<Record<LimitKey, [string, string]>> = {
  projects: ["project", "projects"],
  pagesPerProject: ["page per project", "pages per project"],
  activeTempLinks: ["active temporary link", "active temporary links"],
};

export class LimitError extends Error {
  readonly plan: PlanId;
  readonly key: LimitKey;
  readonly limit: number;
  readonly current: number;

  constructor(plan: PlanId, key: LimitKey, limit: number, current: number) {
    const [one, many] = LIMIT_NOUN[key] ?? [key, key];
    super(
      `The ${PLANS[plan].name} plan includes ${limit} ${limit === 1 ? one : many}. ` +
        (key === "projects"
          ? "Delete a project you no longer need, or upgrade to Pro in Settings → Billing."
          : "Upgrade to Pro in Settings → Billing."),
    );
    this.plan = plan;
    this.key = key;
    this.limit = limit;
    this.current = current;
  }
}

/** Throws `LimitError` if `current + adding` would exceed the plan's limit. */
export function assertWithinLimit(plan: PlanId, key: LimitKey, current: number, adding = 1): void {
  const limit = limitFor(plan, key);
  if (current + adding > limit) throw new LimitError(plan, key, limit, current);
}

/**
 * What a workspace row says about its plan. The webhook handler and trials keep these two
 * columns up to date (`resolvePlan`); reading them needs no extra query.
 */
export type PlanState = { planId: string; planExpiresAt: Date | null };

/**
 * The plan a workspace is on now. Pro only while `planExpiresAt` is in the future (or unset),
 * so a missed cancellation webhook still lapses at the end of the paid period plus grace.
 */
export function planForWorkspace(workspace: PlanState, now: Date = new Date()): PlanId {
  if (workspace.planId !== "pro") return "free";
  if (workspace.planExpiresAt && workspace.planExpiresAt.getTime() <= now.getTime()) return "free";
  return "pro";
}

/** Monthly usage period key, e.g. `2026-11` (UTC). P10 switches to billing anniversaries. */
export function usagePeriod(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

/** Usage metrics (`usage.metric`). */
export const METRICS = {
  agentCredits: "agent_credits",
  mcpCalls: "mcp_calls",
} as const;

/** One credit covers a turn of up to this many tokens (BILLING §3). */
export const CREDIT_INPUT_TOKENS = 20_000;
export const CREDIT_OUTPUT_TOKENS = 2_000;

/**
 * Credits a turn costs so far: 1 credit = up to 20k input + 2k output tokens; larger turns
 * cost more, rounded up (BILLING §3). Tool calls inside the turn are included.
 */
export function turnCredits(usage: { inputTokens: number; outputTokens: number }): number {
  return Math.max(
    1,
    Math.ceil(usage.inputTokens / CREDIT_INPUT_TOKENS),
    Math.ceil(usage.outputTokens / CREDIT_OUTPUT_TOKENS),
  );
}
