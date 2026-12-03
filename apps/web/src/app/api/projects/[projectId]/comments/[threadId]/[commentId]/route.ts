import { commentEditInput } from "@zerocanvas/protocol";
import { json, readJson, withWorkspace } from "@/lib/server/api";
import { deleteComment, editComment } from "@/lib/server/comments";

export const dynamic = "force-dynamic";

type Params = { projectId: string; threadId: string; commentId: string };

/** Authors edit or delete their own comments. */
export const PATCH = withWorkspace<Params>(async (ctx, request, p) =>
  json(
    await editComment(
      ctx.repos,
      ctx.user,
      p.projectId,
      p.threadId,
      p.commentId,
      commentEditInput.parse(await readJson(request)),
    ),
  ),
);

export const DELETE = withWorkspace<Params>(async (ctx, _request, p) =>
  json(await deleteComment(ctx.repos, ctx.user, p.projectId, p.threadId, p.commentId)),
);
