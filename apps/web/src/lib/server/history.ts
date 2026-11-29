import "server-only";
import type { Revision, WorkspaceRepos } from "@truframe/db";
import type { RevisionView } from "@truframe/protocol";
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
});

export async function listRevisions(repos: WorkspaceRepos, projectId: string) {
  if (!(await repos.projects.get(projectId))) throw notFound();
  const [rows, members] = await Promise.all([
    repos.revisions.list(projectId, 500),
    repos.comments.members(),
  ]);
  const names = new Map(members.map((m) => [m.id, m.name]));
  return { revisions: rows.map((r) => revisionDto(r, names)) };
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
