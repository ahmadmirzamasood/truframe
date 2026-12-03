import "server-only";
import { limitFor, type PlanId } from "@zerocanvas/billing";
import type { SkillRow, WorkspaceRepos } from "@zerocanvas/db";
import { sanitizeSkillText, type UserSkillInput } from "@zerocanvas/skills";
import { ApiFailure } from "./api";

/**
 * User skills (Pro, PRD F17). Text is sanitized before it is stored, and the preview endpoint
 * shows the user exactly what the agent will read (SECURITY: "user skills sanitized and shown
 * to the user before activation").
 */
export type SkillDto = {
  id: string;
  name: string;
  description: string;
  body: string;
  updatedAt: string;
};

const dto = (r: SkillRow): SkillDto => ({
  id: r.id,
  name: r.name,
  description: r.description,
  body: r.body,
  updatedAt: r.updatedAt.toISOString(),
});

export function previewSkill(input: UserSkillInput) {
  const body = sanitizeSkillText(input.body);
  const name = sanitizeSkillText(input.name).text.slice(0, 60);
  const description = sanitizeSkillText(input.description).text.slice(0, 300);
  return { name, description, body: body.text, removed: body.removed };
}

export async function listSkills(repos: WorkspaceRepos, plan: PlanId) {
  return { skills: (await repos.skills.list()).map(dto), limit: limitFor(plan, "customSkills") };
}

export async function createSkill(
  repos: WorkspaceRepos,
  plan: PlanId,
  userId: string,
  input: UserSkillInput,
) {
  const limit = limitFor(plan, "customSkills");
  if (limit === 0) throw new ApiFailure("PLAN_REQUIRED", "Custom skills are part of Pro.", 403);
  const clean = previewSkill(input);
  if (!clean.name || !clean.body)
    throw new ApiFailure("INVALID_INPUT", "A skill needs a name and instructions.", 400);
  const row = await repos.skills.createWithinLimit({ ...clean, createdBy: userId }, limit);
  if ("limitReached" in row)
    throw new ApiFailure(
      "LIMIT_REACHED",
      `Your plan includes ${limit} custom skills. Delete one to add another.`,
      403,
    );
  return dto(row);
}

export async function updateSkill(repos: WorkspaceRepos, id: string, input: UserSkillInput) {
  const clean = previewSkill(input);
  const row = await repos.skills.update(id, {
    name: clean.name,
    description: clean.description,
    body: clean.body,
  });
  if (!row) throw new ApiFailure("NOT_FOUND", "That skill doesn't exist.", 404);
  return dto(row);
}
