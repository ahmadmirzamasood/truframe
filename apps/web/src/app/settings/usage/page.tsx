import type { Metadata } from "next";
import { UsagePanel } from "@/components/settings/usage-panel";
import { billingConfig, usageStatus } from "@/lib/server/billing";
import { getServerContext } from "@/lib/server/context";
import { requireWorkspace } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Usage · ZeroCanvas" };

export default async function UsagePage() {
  const ctx = await requireWorkspace();
  const { env } = await getServerContext();
  const status = await usageStatus(ctx, billingConfig(env as unknown as Record<string, unknown>));
  return <UsagePanel initial={status} />;
}
