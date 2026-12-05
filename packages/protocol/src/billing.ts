/** Billing over HTTP (P10-1): what Settings → Billing shows and sends. */
import { z } from "zod";

export const BILLING_PRODUCT_KEYS = ["pro-monthly", "pro-yearly"] as const;

export const checkoutRequest = z.strictObject({ product: z.enum(BILLING_PRODUCT_KEYS) });

export type BillingStatus = {
  plan: "free" | "pro";
  planName: string;
  /** When Pro ends unless a renewal arrives; null on Free. */
  planExpiresAt: string | null;
  subscription: {
    productKey: (typeof BILLING_PRODUCT_KEYS)[number];
    status: string;
    cancelAtPeriodEnd: boolean;
    currentPeriodEnd: string | null;
  } | null;
  trial: { endsAt: string; active: boolean } | null;
  trialAvailable: boolean;
  /** Only the workspace owner may buy, cancel or start a trial. */
  canManage: boolean;
  /** False until the owner sets up the payments provider (docs/runbooks/billing-setup.md). */
  checkoutAvailable: boolean;
  products: { key: (typeof BILLING_PRODUCT_KEYS)[number]; label: string; detail: string }[];
};

/** Top-up packs (P10-2). */
export const TOPUP_PACK_KEYS = ["topup-credits", "topup-mcp"] as const;

export const topupRequest = z.strictObject({ pack: z.enum(TOPUP_PACK_KEYS) });

export type UsageMeter = {
  id: "agent-credits" | "mcp-calls" | "projects" | "storage" | "files";
  label: string;
  used: number;
  /** The plan's limit plus this month's top-ups; null when unlimited. */
  limit: number | null;
  /** Extra allowance bought this month (agent credits and MCP calls only). */
  topups: number;
  level: "ok" | "warn" | "full";
  /** Monthly meters reset; projects, storage and files don't. */
  monthly: boolean;
  unit: "count" | "bytes";
};

/** Settings → Usage, and the warning banner (P10-2). */
export type UsageStatus = {
  plan: "free" | "pro";
  planName: string;
  period: string;
  resetsAt: string;
  meters: UsageMeter[];
  /** Packs this workspace can buy now (Pro, owner, payments set up); empty otherwise. */
  topups: { key: (typeof TOPUP_PACK_KEYS)[number]; label: string; price: string }[];
  /** Why packs aren't offered, in plain words, when `topups` is empty. */
  topupsNote: string | null;
};
