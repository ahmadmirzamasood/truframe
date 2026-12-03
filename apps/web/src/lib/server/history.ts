import "server-only";
import { limitFor, PLANS, type PlanId } from "@zerocanvas/billing";
import type { Revision, WorkspaceRepos } from "@zerocanvas/db";
import type { HistoryLimits, RevisionView } from "@zerocanvas/protocol";
import { ApiFailure, notFound } from "./api";

/**
 * History (P8-2, PRD F19). Revisions are recorded by ProjectRoom; the app lists them with the
 * names of the people (or the agent) behind them and serves each revision's snapshot to the
 * project's own workspace only (T1). Restoring happens in the editor as an ordinary
 * transaction, so nothing here ever changes or removes history.
 */
export const revisionDto = (r: Revision, names: Map<string, string>): RevisionView => ({
  id: r.id,
  createdAt: r.createdAt.getTime(),
  authorKind: r.authorKind,
  authors: r.authorIds.map((id) => ({ id, name: names.get(id) ?? "Someone" })),
  changeCount: r.changeCount,
  summary: r.summary,
  name: r.name,
});

export function historyLimits(plan: PlanId): HistoryLimits {
  const named = limitFor(plan, "namedVersions");
  return {
    historyDays: limitFor(plan, "historyDays"),
    namedVersions: Number.isFinite(named) ? named : null,
  };
}

/** Names (or with null, unnames) a revision within the plan's named versions per project. */
export async function nameRevision(
  repos: WorkspaceRepos,
  plan: PlanId,
  userId: string,
  projectId: string,
  revisionId: string,
  name: string | null,
) {
  if (!(await repos.projects.get(projectId))) throw notFound();
  const missing = () => new ApiFailure("NOT_FOUND", "That version isn't available anymore.", 404);
  if (name === null) {
    const row = await repos.revisions.unname(projectId, revisionId);
    if (!row) throw missing();
    return { name: null };
  }
  const max = limitFor(plan, "namedVersions");
  const row = await repos.revisions.name(projectId, revisionId, name, userId, max);
  if (!row) throw missing();
  if ("limitReached" in row)
    throw new ApiFailure(
      "LIMIT_REACHED",
      `The ${PLANS[plan].name} plan keeps ${max} named versions per project. Unname one first, or upgrade to keep more.`,
      403,
      { limit: max },
    );
  return { name: row.name };
}

export async function listRevisions(repos: WorkspaceRepos, plan: PlanId, projectId: string) {
  if (!(await repos.projects.get(projectId))) throw notFound();
  const [rows, members] = await Promise.all([
    repos.revisions.list(projectId, 500),
    repos.comments.members(),
  ]);
  const names = new Map(members.map((m) => [m.id, m.name]));
  return { revisions: rows.map((r) => revisionDto(r, names)), limits: historyLimits(plan) };
}

/** The R2 key of a revision's snapshot, with the workspace prefix (never from the client). */
export async function revisionSnapshotKey(
  repos: WorkspaceRepos,
  projectId: string,
  revisionId: string,
): Promise<string> {
  if (!(await repos.projects.get(projectId))) throw notFound();
  const row = await repos.revisions.get(projectId, revisionId);
  if (!row?.snapshotKey)
    throw new ApiFailure("NOT_FOUND", "That version isn't available anymore.", 404);
  return `ws/${repos.workspaceId}/${row.snapshotKey}`;
}
