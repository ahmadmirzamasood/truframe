/**
 * Comment threads for the open project (P8-1): loaded from the app, refetched when the room
 * says someone else changed them (or after a reconnect), and after every write of our own.
 */
import type { CommentAnchor, CommentMember, CommentThreadView } from "@zerocanvas/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CommentDraft, CommentsHost } from "./host.ts";

export type CommentsState = {
  threads: CommentThreadView[];
  members: CommentMember[];
  loading: boolean;
  error: string | null;
  /** Each action returns an error message, or null when it worked. */
  create: (anchor: CommentAnchor, draft: CommentDraft) => Promise<string | null>;
  reply: (threadId: string, draft: CommentDraft) => Promise<string | null>;
  resolve: (threadId: string, resolved: boolean) => Promise<string | null>;
  edit: (threadId: string, commentId: string, draft: CommentDraft) => Promise<string | null>;
  remove: (threadId: string, commentId: string) => Promise<string | null>;
  /** The id of the thread the last `create` made. */
  lastCreated: string | null;
};

export function useComments(host: CommentsHost | undefined): CommentsState {
  const [threads, setThreads] = useState<CommentThreadView[]>([]);
  const [members, setMembers] = useState<CommentMember[]>([]);
  const [loading, setLoading] = useState(Boolean(host));
  const [error, setError] = useState<string | null>(null);
  const [lastCreated, setLastCreated] = useState<string | null>(null);
  // Only the newest fetch may write, so a slow older response can't overwrite a newer one.
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    if (!host) return;
    const mine = ++generation.current;
    const r = await host.list();
    if (mine !== generation.current) return;
    setLoading(false);
    if (!r.ok) return setError(r.message);
    setError(null);
    setThreads(r.threads);
    setMembers(r.members);
  }, [host]);

  useEffect(() => {
    if (!host) return;
    void refresh();
    return host.subscribe(() => void refresh());
  }, [host, refresh]);

  const run = useCallback(
    async (call: () => Promise<{ ok: true } | { ok: false; message: string }>) => {
      const r = await call();
      await refresh();
      return r.ok ? null : r.message;
    },
    [refresh],
  );

  const none = async () => "Comments aren't available here.";
  if (!host)
    return {
      threads,
      members,
      loading: false,
      error: null,
      create: none,
      reply: none,
      resolve: none,
      edit: none,
      remove: none,
      lastCreated: null,
    };
  return {
    threads,
    members,
    loading,
    error,
    lastCreated,
    create: (anchor, draft) =>
      run(async () => {
        const r = await host.create(anchor, draft);
        if (r.ok) setLastCreated(r.thread.id);
        return r;
      }),
    reply: (threadId, draft) => run(() => host.reply(threadId, draft)),
    resolve: (threadId, resolved) => run(() => host.resolve(threadId, resolved)),
    edit: (threadId, commentId, draft) => run(() => host.edit(threadId, commentId, draft)),
    remove: (threadId, commentId) => run(() => host.remove(threadId, commentId)),
  };
}
