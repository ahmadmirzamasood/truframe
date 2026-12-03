/**
 * Active skills → system prompt (P7-5). Built-in packs by id; user skills as `user:<id>`,
 * loaded from the workspace's own rows (Pro) and sanitized again on use, in case a row was
 * written before a sanitizer change. Unknown ids are ignored.
 */
import { BUILTIN_SKILLS, type Skill, sanitizeSkillText, skillsPrompt } from "@zerocanvas/skills";

export type UserSkillLoader = (
  id: string,
) => Promise<{ name: string; description: string; body: string } | null>;

export const MAX_ACTIVE_SKILLS = 8;

export async function resolveSkills(
  ids: readonly string[],
  loadUser: UserSkillLoader | null,
): Promise<Skill[]> {
  const out: Skill[] = [];
  for (const id of [...new Set(ids)].slice(0, MAX_ACTIVE_SKILLS)) {
    if (id.startsWith("user:")) {
      const row = loadUser ? await loadUser(id.slice(5)) : null;
      if (row)
        out.push({
          id,
          source: "user",
          name: sanitizeSkillText(row.name).text,
          description: row.description,
          whenToUse: "",
          body: sanitizeSkillText(row.body).text,
        });
      continue;
    }
    const builtin = BUILTIN_SKILLS.find((s) => s.id === id);
    if (builtin) out.push(builtin);
  }
  return out;
}

export { skillsPrompt };
