import { and, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { uuidv7 } from "../ids.ts";
import { projects, revisions } from "../schema/index.ts";

export type Revision = typeof revisions.$inferSelect;

export type NewRevision = Omit<
  Revision,
  "id" | "workspaceId" | "createdAt" | "name" | "namedBy" | "namedAt"
> & { now?: Date };

export const NAMED_LIMIT_REACHED = { limitReached: true } as const;

/** Revision rows for one workspace's projects. */
export function revisionsRepo(db: Db, workspaceId: string) {
  return {
    /** Records a revision; returns null if the project is not in this workspace. */
    async record(input: NewRevision): Promise<Revision | null> {
      const [project] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, input.projectId)));
      if (!project) return null;
      const now = input.now ?? new Date();
      const row: Revision = {
        id: uuidv7(now.getTime()),
        workspaceId,
        projectId: input.projectId,
        frontiers: input.frontiers,
        snapshotKey: input.snapshotKey,
        authorKind: input.authorKind,
        authorIds: input.authorIds,
        changeCount: input.changeCount,
        summary: input.summary,
        name: null,
        namedBy: null,
        namedAt: null,
        createdAt: now,
      };
      await db.insert(revisions).values(row);
      return row;
    },

    /** One revision of one project, or null (also for other workspaces' ids). */
    async get(projectId: string, id: string): Promise<Revision | null> {
      const [row] = await db
        .select()
        .from(revisions)
        .where(
          and(
            eq(revisions.workspaceId, workspaceId),
            eq(revisions.projectId, projectId),
            eq(revisions.id, id),
          ),
        );
      return row ?? null;
    },

    /**
     * Names a revision (P8-3), or renames a named one. A new name counts against `max` named
     * versions per project, checked in the same statement so concurrent requests can't
     * overshoot. Null: no such revision in this workspace's project.
     */
    async name(
      projectId: string,
      id: string,
      name: string,
      by: string,
      max: number,
      now = new Date(),
    ): Promise<Revision | typeof NAMED_LIMIT_REACHED | null> {
      const limit = Number.isFinite(max) ? max : Number.MAX_SAFE_INTEGER;
      const rows = await db
        .update(revisions)
        .set({ name, namedBy: by, namedAt: now })
        .where(
          and(
            eq(revisions.workspaceId, workspaceId),
            eq(revisions.projectId, projectId),
            eq(revisions.id, id),
            sql`(${revisions.name} is not null or (select count(*) from ${revisions} r where r.workspace_id = ${workspaceId} and r.project_id = ${projectId} and r.name is not null) < ${limit})`,
          ),
        )
        .returning();
      if (rows[0]) return rows[0];
      return (await this.get(projectId, id)) ? NAMED_LIMIT_REACHED : null;
    },

    /** Turns a named version back into an ordinary revision. */
    async unname(projectId: string, id: string): Promise<Revision | null> {
      const rows = await db
        .update(revisions)
        .set({ name: null, namedBy: null, namedAt: null })
        .where(
          and(
            eq(revisions.workspaceId, workspaceId),
            eq(revisions.projectId, projectId),
            eq(revisions.id, id),
          ),
        )
        .returning();
      return rows[0] ?? null;
    },

    async countNamed(projectId: string): Promise<number> {
      const [row] = await db
        .select({ n: sql<number>`count(*)` })
        .from(revisions)
        .where(
          and(
            eq(revisions.workspaceId, workspaceId),
            eq(revisions.projectId, projectId),
            isNotNull(revisions.name),
          ),
        );
      return Number(row?.n ?? 0);
    },

    /**
     * Retention (P8-3): revisions created before `cutoff` that the plan no longer keeps. In
     * each project the newest `keepNamed` named versions (by when they were named) are kept
     * whatever their age; older named versions beyond that count expire like any revision.
     */
    async expired(cutoff: Date, keepNamed: number, limit = 500): Promise<Revision[]> {
      const old = await db
        .select()
        .from(revisions)
        .where(and(eq(revisions.workspaceId, workspaceId), lt(revisions.createdAt, cutoff)))
        .orderBy(revisions.createdAt)
        .limit(limit);
      if (!old.some((r) => r.name !== null)) return old;
      const named = await db
        .select({ id: revisions.id, projectId: revisions.projectId })
        .from(revisions)
        .where(and(eq(revisions.workspaceId, workspaceId), isNotNull(revisions.name)))
        .orderBy(desc(revisions.namedAt), desc(revisions.id));
      const kept = new Set<string>();
      const perProject = new Map<string, number>();
      for (const r of named) {
        const n = perProject.get(r.projectId) ?? 0;
        if (n < keepNamed) kept.add(r.id);
        perProject.set(r.projectId, n + 1);
      }
      return old.filter((r) => !kept.has(r.id));
    },

    /** Deletes revision rows (their snapshots are the caller's to delete first). */
    async remove(ids: string[]): Promise<number> {
      let n = 0;
      for (let i = 0; i < ids.length; i += 50) {
        const rows = await db
          .delete(revisions)
          .where(
            and(
              eq(revisions.workspaceId, workspaceId),
              inArray(revisions.id, ids.slice(i, i + 50)),
            ),
          )
          .returning({ id: revisions.id });
        n += rows.length;
      }
      return n;
    },

    /** Newest first. */
    async list(projectId: string, limit = 50): Promise<Revision[]> {
      return db
        .select()
        .from(revisions)
        .where(and(eq(revisions.workspaceId, workspaceId), eq(revisions.projectId, projectId)))
        .orderBy(desc(revisions.createdAt), desc(revisions.id))
        .limit(limit);
    },
  };
}
