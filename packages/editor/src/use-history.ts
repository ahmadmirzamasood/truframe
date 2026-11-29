/**
 * History state (P8-2): the revision list, refetched when the room records a new revision,
 * and revision documents, kept once loaded (a revision never changes).
 */
import type { ProjectDocument } from "@truframe/model";
import type { RevisionView } from "@truframe/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HistoryHost } from "./host.ts";

export type HistoryState = {
  revisions: RevisionView[];
  loading: boolean;
  error: string | null;
  open: (
    revisionId: string,
  ) => Promise<{ ok: true; doc: ProjectDocument } | { ok: false; message: string }>;
};

export function useHistory(host: HistoryHost | undefined, active: boolean): HistoryState {
  const [revisions, setRevisions] = useState<RevisionView[]>([]);
  const [loading, setLoading] = useState(Boolean(host));
  const [error, setError] = useState<string | null>(null);
  const docs = useRef(new Map<string, ProjectDocument>());
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    if (!host) return;
    const mine = ++generation.current;
    const r = await host.list();
    if (mine !== generation.current) return;
    setLoading(false);
    if (!r.ok) return setError(r.message);
    setError(null);
    setRevisions(r.revisions);
  }, [host]);

  // Only while the tab is open: History isn't needed otherwise.
  useEffect(() => {
    if (!host || !active) return;
    void refresh();
    return host.subscribe(() => void refresh());
  }, [host, active, refresh]);

  const open = useCallback(
    async (revisionId: string) => {
      const cached = docs.current.get(revisionId);
      if (cached) return { ok: true as const, doc: cached };
      if (!host) return { ok: false as const, message: "History isn't available here." };
      const r = await host.document(revisionId);
      if (!r.ok) return r;
      docs.current.set(revisionId, r.doc);
      return { ok: true as const, doc: r.doc };
    },
    [host],
  );

  return { revisions, loading, error, open };
}
