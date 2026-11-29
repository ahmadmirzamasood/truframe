import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { uuidv7 } from "../ids.ts";
import { skills } from "../schema/index.ts";

export type SkillRow = typeof skills.$inferSelect;
export const SKILL_LIMIT_REACHED = { limitReached: true } as const;

/** User skills of one workspace. Every statement filters on `workspaceId`. */
export function skillsRepo(db: Db, workspaceId: string) {
  const mine = (id: string) => and(eq(skills.workspaceId, workspaceId), eq(skills.id, id));
  return {
    async list(): Promise<SkillRow[]> {
      return db
        .select()
        .from(skills)
        .where(eq(skills.workspaceId, workspaceId))
        .orderBy(desc(skills.updatedAt));
    },

    async get(id: string): Promise<SkillRow | null> {
      return (await db.select().from(skills).where(mine(id)).limit(1))[0] ?? null;
    },

    /** Inserts unless the workspace already has `max` skills; one statement, so no race. */
    async createWithinLimit(
      input: { name: string; description: string; body: string; createdBy: string | null },
      max: number,
      now = new Date(),
    ): Promise<SkillRow | typeof SKILL_LIMIT_REACHED> {
      const limit = Number.isFinite(max) ? max : Number.MAX_SAFE_INTEGER;
      const id = uuidv7(now.getTime());
      const t = now.getTime();
      const result = await db.run(sql`
        insert into ${skills} (id, workspace_id, name, description, body, created_by, created_at, updated_at)
        select ${id}, ${workspaceId}, ${input.name}, ${input.description}, ${input.body}, ${input.createdBy}, ${t}, ${t}
        where (select count(*) from ${skills} where workspace_id = ${workspaceId}) < ${limit}`);
      if (!result.meta.changes) return SKILL_LIMIT_REACHED;
      return (await this.get(id)) as SkillRow;
    },

    async update(
      id: string,
      fields: { name?: string; description?: string; body?: string },
      now = new Date(),
    ) {
      const rows = await db
        .update(skills)
        .set({ ...fields, updatedAt: now })
        .where(mine(id))
        .returning();
      return rows[0] ?? null;
    },

    async remove(id: string): Promise<boolean> {
      return (await db.delete(skills).where(mine(id)).returning({ id: skills.id })).length > 0;
    },
  };
}
