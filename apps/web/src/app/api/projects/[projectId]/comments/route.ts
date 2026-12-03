import { newCommentThreadInput } from "@zerocanvas/protocol";
import { json, readJson, withWorkspace } from "@/lib/server/api";
import { commentNotifier } from "@/lib/server/comment-notifier";
import { createThread, listComments } from "@/lib/server/comments";

export const dynamic = "force-dynamic";

export const GET = withWorkspace<{ projectId: string }>(async (ctx, _request, { projectId }) =>
  json(await listComments(ctx.repos, projectId)),
);

export const POST = withWorkspace<{ projectId: string }>(async (ctx, request, { projectId }) =>
  json(
    await createThread(
      ctx.repos,
      ctx.user,
      projectId,
      newCommentThreadInput.parse(await readJson(request)),
      await commentNotifier(),
    ),
    201,
  ),
);
