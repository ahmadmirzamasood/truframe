import { limitFor, planForWorkspace } from "@zerocanvas/billing";
import { type Db, forWorkspace, workspacesRepo } from "@zerocanvas/db";

/** The part of R2 the job uses (deletes up to 1,000 keys per call). */
export type SnapshotStore = { delete(keys: string[]): Promise<void> };

const DAY_MS = 86_400_000;

/**
 * History retention (P8-3, BILLING "History"). For every workspace, revisions older than the
 * plan's `historyDays` are deleted with their snapshots, except each project's newest
 * `namedVersions` named versions, which are kept however old. Snapshots go first: if R2 fails,
 * the rows stay and the next run retries; a row is never left pointing at a missing file.
 * The live document lives in ProjectRoom, so retention never changes what anyone is editing.
 */
export async function compactHistory(
  db: Db,
  files: SnapshotStore,
  now = new Date(),
): Promise<{ workspaces: number; revisions: number }> {
  let after: string | null = null;
  let workspaces = 0;
  let revisions = 0;
  for (;;) {
    const page = await workspacesRepo(db).page(after);
    if (!page.length) break;
    for (const ws of page) {
      workspaces++;
      const plan = planForWorkspace(ws);
      const cutoff = new Date(now.getTime() - limitFor(plan, "historyDays") * DAY_MS);
      const repos = forWorkspace(db, ws.id);
      for (;;) {
        const expired = await repos.revisions.expired(cutoff, limitFor(plan, "namedVersions"));
        if (!expired.length) break;
        const keys = expired.flatMap((r) =>
          r.snapshotKey ? [`ws/${ws.id}/${r.snapshotKey}`] : [],
        );
        for (let i = 0; i < keys.length; i += 1000) await files.delete(keys.slice(i, i + 1000));
        revisions += await repos.revisions.remove(expired.map((r) => r.id));
        if (expired.length < 500) break;
      }
    }
    after = page.at(-1)?.id ?? null;
  }
  return { workspaces, revisions };
}
