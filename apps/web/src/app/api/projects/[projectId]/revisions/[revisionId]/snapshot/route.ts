import { notFound, withWorkspace } from "@/lib/server/api";
import { getServerContext } from "@/lib/server/context";
import { revisionSnapshotKey } from "@/lib/server/history";

export const dynamic = "force-dynamic";

/** The revision's Loro snapshot; the editor opens it to preview, compare or restore. */
export const GET = withWorkspace<{ projectId: string; revisionId: string }>(
  async (ctx, _request, { projectId, revisionId }) => {
    const key = await revisionSnapshotKey(ctx.repos, projectId, revisionId);
    const { env } = await getServerContext();
    const obj = await env.FILES.get(key);
    if (!obj) throw notFound();
    return new Response(obj.body, {
      headers: {
        "content-type": "application/octet-stream",
        "cache-control": "private, max-age=3600, immutable",
        "x-content-type-options": "nosniff",
      },
    });
  },
);
