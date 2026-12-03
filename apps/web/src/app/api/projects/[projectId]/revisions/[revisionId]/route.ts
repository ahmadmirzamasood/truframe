import { planForWorkspace } from "@zerocanvas/billing";
import { revisionNameInput } from "@zerocanvas/protocol";
import { json, readJson, withWorkspace } from "@/lib/server/api";
import { nameRevision } from "@/lib/server/history";

export const dynamic = "force-dynamic";

/** Name a version (`{ name }`), or unname it (`{ name: null }`). */
export const PATCH = withWorkspace<{ projectId: string; revisionId: string }>(
  async (ctx, request, { projectId, revisionId }) => {
    const { name } = revisionNameInput.parse(await readJson(request));
    return json(
      await nameRevision(
        ctx.repos,
        planForWorkspace(ctx.workspace),
        ctx.user.id,
        projectId,
        revisionId,
        name,
      ),
    );
  },
);
