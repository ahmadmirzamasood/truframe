import { userSkillInput } from "@zerocanvas/skills";
import { json, readJson, withWorkspace } from "@/lib/server/api";
import { previewSkill } from "@/lib/server/user-skills";

export const dynamic = "force-dynamic";

/** What the agent would read for this skill, and what sanitizing removed. Stores nothing. */
export const POST = withWorkspace(async (_ctx, request) =>
  json(previewSkill(userSkillInput.parse(await readJson(request)))),
);
