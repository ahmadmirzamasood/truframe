import { userSkillInput } from "@zerocanvas/skills";
import { ApiFailure, json, readJson, withWorkspace } from "@/lib/server/api";
import { updateSkill } from "@/lib/server/user-skills";

export const dynamic = "force-dynamic";

export const PATCH = withWorkspace<{ skillId: string }>(async (ctx, request, { skillId }) =>
  json(await updateSkill(ctx.repos, skillId, userSkillInput.parse(await readJson(request)))),
);

export const DELETE = withWorkspace<{ skillId: string }>(async (ctx, _request, { skillId }) => {
  if (!(await ctx.repos.skills.remove(skillId)))
    throw new ApiFailure("NOT_FOUND", "That skill doesn't exist.", 404);
  return json({ ok: true });
});
