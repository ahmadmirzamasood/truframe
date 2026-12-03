import { planForWorkspace } from "@zerocanvas/billing";
import { json, withWorkspace } from "@/lib/server/api";
import { listRevisions } from "@/lib/server/history";

export const dynamic = "force-dynamic";

export const GET = withWorkspace<{ projectId: string }>(async (ctx, _request, { projectId }) =>
  json(await listRevisions(ctx.repos, planForWorkspace(ctx.workspace), projectId)),
);
