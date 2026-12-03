/** Skill packs (PRD F17): built-in packs, user skill sanitizing, and the prompt they become. */
import { BUILTIN_SKILLS } from "./builtin.generated.ts";
import type { Skill } from "./skill.ts";

export const packageName = "@zerocanvas/skills" as const;
export * from "./skill.ts";
export { BUILTIN_SKILLS };

export function builtinSkill(id: string): Skill | undefined {
  return BUILTIN_SKILLS.find((s) => s.id === id);
}
