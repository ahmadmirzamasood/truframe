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
