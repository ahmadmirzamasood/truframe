import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { uuidv7 } from "../ids.ts";
import { publishes } from "../schema/index.ts";
import { BUILD_STALE_MS } from "./builds.ts";

export type Publish = typeof publishes.$inferSelect;
export type PublishProvider = Publish["provider"];

export const PUBLISH_BUSY = { busy: true } as const;

/** Where one workspace's projects are published. Every statement filters on `workspaceId`. */
export function publishesRepo(db: Db, workspaceId: string) {
  const run = (runId: string) =>
    and(eq(publishes.workspaceId, workspaceId), eq(publishes.runId, runId));
  const running = inArray(publishes.status, ["queued", "working"]);
  const dead = (now: Date) => lt(publishes.updatedAt, new Date(now.getTime() - BUILD_STALE_MS));
  return {
    async get(projectId: string, provider: PublishProvider): Promise<Publish | null> {
      const [row] = await db
        .select()
        .from(publishes)
        .where(
          and(
            eq(publishes.workspaceId, workspaceId),
            eq(publishes.projectId, projectId),
            eq(publishes.provider, provider),
          ),
        )
        .limit(1);
      return row ?? null;
    },

    /** A run whose worker went away. */
    isDead: (p: Publish, now = Date.now()): boolean =>
      (p.status === "queued" || p.status === "working") &&
      p.updatedAt.getTime() < now - BUILD_STALE_MS,

    /**
     * Queues a run, unless the project's last one is still going. The caller has checked that
     * the project is in this workspace.
     */
    async start(
      input: Pick<
        Publish,
        "projectId" | "provider" | "target" | "last" | "revisionId" | "acceptedHead" | "createdBy"
      >,
      now = new Date(),
    ): Promise<Publish | typeof PUBLISH_BUSY> {
      const set = {
        ...input,
        runId: uuidv7(now.getTime()),
        status: "queued" as const,
        error: null,
        movedTo: null,
        updatedAt: now,
      };
      const [row] = await db
        .insert(publishes)
        .values({ ...set, workspaceId })
        .onConflictDoUpdate({
          target: [publishes.projectId, publishes.provider],
          set,
          setWhere: and(eq(publishes.workspaceId, workspaceId), or(sql`not ${running}`, dead(now))),
        })
        .returning();
      return row ?? PUBLISH_BUSY;
    },

    /** Takes a queued run, so a message delivered twice publishes once. */
    async claim(runId: string, now = new Date()): Promise<Publish | null> {
      const [row] = await db
        .update(publishes)
        .set({ status: "working", updatedAt: now })
        .where(
          and(
            run(runId),
            or(eq(publishes.status, "queued"), and(eq(publishes.status, "working"), dead(now))),
          ),
        )
        .returning();
      return row ?? null;
    },

    /** Puts a claimed run back in the queue after a failure on our side. */
    async release(runId: string): Promise<void> {
      await db
        .update(publishes)
        .set({ status: "queued" })
        .where(and(run(runId), eq(publishes.status, "working")));
    },

    async finish(
      runId: string,
      result: { last: Record<string, unknown> } | { error: string; movedTo?: string },
      now = new Date(),
    ): Promise<void> {
      await db
        .update(publishes)
        .set({
          ...("error" in result
            ? { status: "failed" as const, error: result.error, movedTo: result.movedTo ?? null }
            : { status: "done" as const, last: result.last }),
          updatedAt: now,
        })
        .where(and(run(runId), running));
    },
  };
}
