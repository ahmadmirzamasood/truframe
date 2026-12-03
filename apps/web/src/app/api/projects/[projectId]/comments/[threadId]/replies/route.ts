import { commentReplyInput } from "@zerocanvas/protocol";
import { json, readJson, withWorkspace } from "@/lib/server/api";
import { commentNotifier } from "@/lib/server/comment-notifier";
import { replyToThread } from "@/lib/server/comments";

export const dynamic = "force-dynamic";

export const POST = withWorkspace<{ projectId: string; threadId: string }>(
  async (ctx, request, { projectId, threadId }) =>
    json(
      await replyToThread(
        ctx.repos,
        ctx.user,
        projectId,
        threadId,
        commentReplyInput.parse(await readJson(request)),
        await commentNotifier(),
      ),
      201,
    ),
);
