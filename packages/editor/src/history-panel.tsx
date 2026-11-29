"use client";

/**
 * The History tab (PRD F19, P8-2): revisions grouped into sessions with who made them (people
 * or the agent) and a summary, preview of any revision, restore (a new revision, never a
 * rewrite), and compare between two versions.
 */
import type { RevisionView } from "@truframe/protocol";
import { Button } from "@truframe/ui/components/button";
import { cn } from "@truframe/ui/lib/utils";
import { BotIcon, GitCompareIcon, HistoryIcon, Loader2Icon, UserIcon, XIcon } from "lucide-react";
import { useMemo } from "react";
import { type Change, groupSessions } from "./history.ts";

/** "current" is the live document. */
export type VersionRef = string | "current";

export type CompareState = {
  picks: VersionRef[];
  /** Null while loading, or when fewer than two versions are picked. */
  changes: Change[] | null;
  error: string | null;
};

export type HistoryPanelProps = {
  revisions: RevisionView[];
  loading: boolean;
  error: string | null;
  /** The revision shown on the canvas, or null for the current version. */
  viewing: string | null;
  opening: string | null;
  onView: (revision: RevisionView | null) => void;
  compare: CompareState | null;
  onCompareToggle: () => void;
  onComparePick: (ref: VersionRef) => void;
  /** Shown under the list (retention by plan, P8-3). */
  footer?: React.ReactNode;
};

export function formatWhen(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const today = new Date(now);
  const yesterday = new Date(now - 86_400_000);
  const sameDay = (x: Date) => x.toDateString() === d.toDateString();
  if (sameDay(today)) return `Today ${time}`;
  if (sameDay(yesterday)) return `Yesterday ${time}`;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
}

function who(r: { authorKind: "user" | "agent"; authors: string[] }) {
  const people = r.authors.join(", ") || "Someone";
  return r.authorKind === "agent" ? `Agent for ${people}` : people;
}

export function HistoryPanel(props: HistoryPanelProps) {
  const sessions = useMemo(() => groupSessions(props.revisions), [props.revisions]);
  const comparing = props.compare !== null;
  const pickIndex = (ref: VersionRef) => props.compare?.picks.indexOf(ref) ?? -1;

  const row = (
    ref: VersionRef,
    title: string,
    detail: string | null,
    revision: RevisionView | null,
  ) => {
    const active = (props.viewing ?? "current") === ref;
    const pick = pickIndex(ref);
    return (
      <li key={ref}>
        <button
          type="button"
          data-testid="history-version"
          aria-current={!comparing && active ? "true" : undefined}
          aria-pressed={comparing ? pick >= 0 : undefined}
          onClick={() => (comparing ? props.onComparePick(ref) : props.onView(revision))}
          className={cn(
            "grid w-full grid-cols-[1fr_auto] items-center gap-x-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring",
            !comparing && active && "bg-sky-50 text-sky-950 hover:bg-sky-100",
            comparing && pick >= 0 && "bg-violet-50 text-violet-950",
          )}
        >
          <span className="line-clamp-2 font-medium break-words">{title}</span>
          <span className="row-span-2 flex items-center">
            {props.opening === ref ? (
              <Loader2Icon
                className="size-3.5 animate-spin text-muted-foreground"
                aria-label="Opening"
              />
            ) : comparing && pick >= 0 ? (
              <span className="grid size-5 place-items-center rounded-full bg-violet-600 text-[10px] font-semibold text-white">
                {pick === 0 ? "A" : "B"}
              </span>
            ) : null}
          </span>
          {detail ? <span className="truncate text-xs text-muted-foreground">{detail}</span> : null}
        </button>
      </li>
    );
  };

  return (
    <section aria-label="History" className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1.5 border-b px-3 py-2">
        <HistoryIcon className="size-4 text-muted-foreground" aria-hidden />
        <span className="text-sm font-medium">Versions</span>
        <Button
          size="sm"
          variant={comparing ? "default" : "outline"}
          className="ml-auto"
          aria-pressed={comparing}
          onClick={props.onCompareToggle}
        >
          {comparing ? <XIcon aria-hidden /> : <GitCompareIcon aria-hidden />}
          {comparing ? "Done" : "Compare"}
        </Button>
      </div>
      {comparing ? (
        <p className="border-b bg-violet-50/60 px-3 py-1.5 text-xs text-violet-950">
          Pick two versions to see what changed between them.
        </p>
      ) : null}
      {props.error ? (
        <p
          role="alert"
          className="mx-3 mt-2 rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
        >
          {props.error}
        </p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <ul aria-label="Current version">
          {row("current", "Current version", "Live, what everyone is editing", null)}
        </ul>
        {props.loading && !props.revisions.length ? (
          <p className="px-2 py-4 text-sm text-muted-foreground">Loading history…</p>
        ) : null}
        {!props.loading && !props.revisions.length ? (
          <p className="px-2 py-4 text-sm text-muted-foreground">
            No saved versions yet. Truframe saves one every few minutes while you edit, and one for
            each agent turn.
          </p>
        ) : null}
        {sessions.map((s) => (
          <section key={s.id} aria-label={`${who(s)}, ${formatWhen(s.end)}`} className="mt-3">
            <h3 className="flex items-center gap-1.5 px-2 pb-1 text-xs text-muted-foreground">
              {s.authorKind === "agent" ? (
                <BotIcon className="size-3.5 text-violet-600" aria-hidden />
              ) : (
                <UserIcon className="size-3.5" aria-hidden />
              )}
              <span className="truncate font-medium text-foreground">{who(s)}</span>
              <span className="ml-auto shrink-0 tabular-nums">{formatWhen(s.end)}</span>
            </h3>
            <ul aria-label="Versions in this session" className="border-l pl-1.5 ml-3.5">
              {s.revisions.map((r) =>
                row(
                  r.id,
                  r.summary ?? `${r.changeCount} ${r.changeCount === 1 ? "change" : "changes"}`,
                  formatWhen(r.createdAt),
                  r,
                ),
              )}
            </ul>
          </section>
        ))}
        {props.footer}
      </div>
      {props.compare && props.compare.picks.length === 2 ? (
        <CompareResult compare={props.compare} />
      ) : null}
    </section>
  );
}

const KIND_LABEL: Record<Change["kind"], string> = {
  added: "Added",
  removed: "Removed",
  changed: "Changed",
  moved: "Moved",
};
const KIND_TONE: Record<Change["kind"], string> = {
  added: "bg-emerald-100 text-emerald-900",
  removed: "bg-red-100 text-red-900",
  changed: "bg-sky-100 text-sky-900",
  moved: "bg-amber-100 text-amber-900",
};

function CompareResult({ compare }: { compare: CompareState }) {
  return (
    <div className="max-h-[45%] min-h-0 overflow-y-auto border-t p-3" data-testid="compare-result">
      <p className="mb-2 text-xs font-medium text-muted-foreground">Changes from A to B</p>
      {compare.error ? (
        <p role="alert" className="text-xs text-destructive">
          {compare.error}
        </p>
      ) : compare.changes === null ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2Icon className="size-3.5 animate-spin" aria-hidden /> Comparing…
        </p>
      ) : compare.changes.length === 0 ? (
        <p className="text-sm text-muted-foreground">These versions are the same.</p>
      ) : (
        <ul aria-label="Changes" className="space-y-1 text-sm">
          {compare.changes.map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list computed once
            <li key={i} className="flex items-baseline gap-1.5" data-testid="compare-change">
              <span
                className={cn("shrink-0 rounded px-1 text-[11px] font-medium", KIND_TONE[c.kind])}
              >
                {KIND_LABEL[c.kind]}
              </span>
              <span className="text-xs text-muted-foreground">{c.area}</span>
              <span className="min-w-0 truncate">{c.label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
