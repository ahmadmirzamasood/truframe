import { and, eq, lte, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { agentRuns } from "../schema/index.ts";

/** Longest a run holds its slot; a turn that crashes frees it after this. */
export const AGENT_RUN_LEASE_MS = 15 * 60_000;

/** Concurrent agent runs per workspace (P10-3). */
export function agentRunsRepo(db: Db, workspaceId: string) {
  return {
    /**
     * Takes a slot when fewer than `max` unexpired runs exist, in one statement, so two turns
     * starting together can't both take the last slot. Returns false when the workspace is full.
     */
    async acquire(id: string, max: number, now: Date = new Date()): Promise<boolean> {
      await db
        .delete(agentRuns)
        .where(and(eq(agentRuns.workspaceId, workspaceId), lte(agentRuns.expiresAt, now)));
      if (!Number.isFinite(max)) max = Number.MAX_SAFE_INTEGER;
      const expires = new Date(now.getTime() + AGENT_RUN_LEASE_MS);
      const rows = await db.all<{ id: string }>(sql`
        insert into ${agentRuns} (id, workspace_id, started_at, expires_at)
        select ${id}, ${workspaceId}, ${now.getTime()}, ${expires.getTime()}
        where (
          select count(*) from ${agentRuns}
          where workspace_id = ${workspaceId} and expires_at > ${now.getTime()}
        ) < ${max}
        returning id`);
      return rows.length > 0;
    },

    async release(id: string): Promise<void> {
      await db
        .delete(agentRuns)
        .where(and(eq(agentRuns.workspaceId, workspaceId), eq(agentRuns.id, id)));
    },

    async active(now: Date = new Date()): Promise<number> {
      const [row] = await db
        .select({ n: sql<number>`count(*)` })
        .from(agentRuns)
        .where(
          and(
            eq(agentRuns.workspaceId, workspaceId),
            sql`${agentRuns.expiresAt} > ${now.getTime()}`,
          ),
        );
      return Number(row?.n ?? 0);
    },
  };
}
