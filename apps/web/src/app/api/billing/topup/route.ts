import { topupRequest } from "@zerocanvas/protocol";
import { json, readJson, withWorkspace } from "@/lib/server/api";
import { billingConfig, startTopup } from "@/lib/server/billing";
import { getServerContext } from "@/lib/server/context";

export const dynamic = "force-dynamic";

/** Opens checkout for a top-up pack (Pro). The paid-order webhook adds the allowance. */
export const POST = withWorkspace(async (ctx, request) => {
  const { pack } = topupRequest.parse(await readJson(request));
  const { env } = await getServerContext();
  const config = billingConfig(env as unknown as Record<string, unknown>);
  return json(await startTopup(ctx, config, pack, request));
});
