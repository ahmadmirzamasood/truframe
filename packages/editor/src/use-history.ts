/**
 * History state (P8-2): the revision list, refetched when the room records a new revision,
 * and revision documents, kept once loaded (a revision never changes).
 */
import type { ProjectDocument } from "@zerocanvas/model";
import type { HistoryLimits, RevisionView } from "@zerocanvas/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HistoryHost } from "./host.ts";

export type HistoryState = {
  revisions: RevisionView[];
  limits: HistoryLimits | null;
  loading: boolean;
  /** Names a revision ("current": the current state first becomes a revision). */
  name: (ref: string, name: string | null) => Promise<string | null>;
  error: string | null;
  open: (
    revisionId: string,
  ) => Promise<{ ok: true; doc: ProjectDocument } | { ok: false; message: string }>;
};

export function useHistory(host: HistoryHost | undefined, active: boolean): HistoryState {
  const [revisions, setRevisions] = useState<RevisionView[]>([]);
  const [limits, setLimits] = useState<HistoryLimits | null>(null);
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
    setLimits(r.limits);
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

  const name = useCallback(
    async (ref: string, value: string | null) => {
      if (!host) return "History isn't available here.";
      let id = ref;
      if (ref === "current") {
        const c = await host.checkpoint();
        if (!c.ok) return c.message;
        id = c.revisionId;
      }
      const r = await host.name(id, value);
      await refresh();
      return r.ok ? null : r.message;
    },
    [host, refresh],
  );

  return { revisions, limits, loading, error, open, name };
}
