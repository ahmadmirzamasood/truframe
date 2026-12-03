import { planForWorkspace } from "@zerocanvas/billing";
import { userSkillInput } from "@zerocanvas/skills";
import { json, readJson, withWorkspace } from "@/lib/server/api";
import { createSkill, listSkills } from "@/lib/server/user-skills";

export const dynamic = "force-dynamic";

export const GET = withWorkspace(async (ctx) =>
  json(await listSkills(ctx.repos, planForWorkspace(ctx.workspace))),
);

export const POST = withWorkspace(async (ctx, request) =>
  json(
    await createSkill(
      ctx.repos,
      planForWorkspace(ctx.workspace),
      ctx.user.id,
      userSkillInput.parse(await readJson(request)),
    ),
    201,
  ),
);
