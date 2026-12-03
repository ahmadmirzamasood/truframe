import { commentThreadPatch } from "@zerocanvas/protocol";
import { json, readJson, withWorkspace } from "@/lib/server/api";
import { setThreadResolved } from "@/lib/server/comments";

export const dynamic = "force-dynamic";

/** Resolve or reopen a thread. */
export const PATCH = withWorkspace<{ projectId: string; threadId: string }>(
  async (ctx, request, { projectId, threadId }) => {
    const { resolved } = commentThreadPatch.parse(await readJson(request));
    return json(await setThreadResolved(ctx.repos, ctx.user, projectId, threadId, resolved));
  },
);
