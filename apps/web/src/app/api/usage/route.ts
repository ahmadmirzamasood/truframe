import { json, withWorkspace } from "@/lib/server/api";
import { billingConfig, usageStatus } from "@/lib/server/billing";
import { getServerContext } from "@/lib/server/context";

export const dynamic = "force-dynamic";

/** This month's usage against the plan's limits (Settings → Usage, warning banner). */
export const GET = withWorkspace(async (ctx) => {
  const { env } = await getServerContext();
  return json(await usageStatus(ctx, billingConfig(env as unknown as Record<string, unknown>)));
});
