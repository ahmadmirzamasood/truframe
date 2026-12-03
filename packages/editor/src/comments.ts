/**
 * Comment anchors and mentions (P8-1, ARCHITECTURE §7). A thread is pinned to a layer id with
 * an offset given as fractions of the layer's box, so the pin follows the layer wherever it
 * moves, resizes or reflows, even onto another page. Whether a thread is attached is worked
 * out from the current document every time: a deleted layer makes it "detached", and undoing
 * the delete brings it back.
 */
import type { BreakpointId, ProjectDocument } from "@zerocanvas/model";
import type { CommentAnchor, CommentMember, CommentThreadView } from "@zerocanvas/protocol";
import { ownerOf, parentMap } from "./tree.ts";

export type Rect = { x: number; y: number; width: number; height: number };

export type AnchorState =
  | { status: "attached"; pageId: string; nodeId: string | null }
  | { status: "detached"; reason: "layer" | "page" };

/** Where a thread is now, following its layer. */
export function resolveAnchor(
  doc: ProjectDocument,
  anchor: Pick<CommentAnchor, "pageId" | "nodeId">,
  parents = parentMap(doc),
): AnchorState {
  if (anchor.nodeId === null) {
    return doc.pages.some((p) => p.id === anchor.pageId)
      ? { status: "attached", pageId: anchor.pageId, nodeId: null }
      : { status: "detached", reason: "page" };
  }
  const owner = ownerOf(doc, anchor.nodeId, parents);
  // A layer that now lives inside a component's main isn't on any page to pin to.
  if (owner?.kind !== "page") return { status: "detached", reason: "layer" };
  return { status: "attached", pageId: owner.id, nodeId: anchor.nodeId };
}

/** The breakpoint a pin shows on: its own, or Desktop once that breakpoint was removed. */
export function pinBreakpoint(doc: ProjectDocument, bp: BreakpointId): BreakpointId {
  return doc.breakpoints[bp] ? bp : "desktop";
}

/** The pin's point inside its layer's box (frame-local world pixels). */
export function pinPoint(box: Rect, at: { x: number; y: number }) {
  return { x: box.x + at.x * box.width, y: box.y + at.y * box.height };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

/** The offset of a point inside a box, as 0–1 fractions (4 decimals). */
export function offsetIn(box: Rect, p: { x: number; y: number }) {
  const f = (v: number) => Math.round(clamp01(v) * 10_000) / 10_000;
  return {
    x: f(box.width > 0 ? (p.x - box.x) / box.width : 0),
    y: f(box.height > 0 ? (p.y - box.y) / box.height : 0),
  };
}

export type ThreadFilter = "open" | "resolved";

/** Open or resolved threads; on a page, its own threads first, then detached ones. */
export function visibleThreads(
  doc: ProjectDocument,
  threads: readonly CommentThreadView[],
  filter: ThreadFilter,
): { thread: CommentThreadView; anchor: AnchorState }[] {
  const parents = parentMap(doc);
  return threads
    .filter((t) => (filter === "open" ? t.resolvedAt === null : t.resolvedAt !== null))
    .map((thread) => ({ thread, anchor: resolveAnchor(doc, thread, parents) }));
}

/** Number shown on each pin: threads in the order they were created, 1-based. */
export function pinNumbers(threads: readonly CommentThreadView[]): Map<string, number> {
  const sorted = [...threads].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  return new Map(sorted.map((t, i) => [t.id, i + 1]));
}

/** The `@query` being typed right before the caret, if any. */
export function mentionAt(text: string, caret: number): { query: string; start: number } | null {
  const m = /(?:^|\s)@([\p{L}\p{N}._-]{0,40})$/u.exec(text.slice(0, caret));
  if (!m) return null;
  const query = m[1] ?? "";
  return { query, start: caret - query.length - 1 };
}

/** Members whose name starts a word with the query (case-insensitive), at most 6. */
export function mentionMatches(members: readonly CommentMember[], query: string) {
  const q = query.toLowerCase();
  return members
    .filter(
      (m) =>
        m.name
          .toLowerCase()
          .split(/\s+/)
          .some((w) => w.startsWith(q)) || !q,
    )
    .slice(0, 6);
}

/** Replaces the `@query` before the caret with `@Name `. */
export function insertMention(text: string, caret: number, name: string) {
  const at = mentionAt(text, caret);
  if (!at) return { text, caret };
  const inserted = `@${name} `;
  return {
    text: text.slice(0, at.start) + inserted + text.slice(caret),
    caret: at.start + inserted.length,
  };
}

/** The picked members still mentioned by name in the final text. */
export function mentionedIds(body: string, picked: readonly CommentMember[]): string[] {
  return [...new Set(picked.filter((m) => body.includes(`@${m.name}`)).map((m) => m.id))];
}

/** Splits a body into text and `@Name` parts for display (plain text; never HTML). */
export function bodyParts(
  body: string,
  mentions: readonly string[],
  members: readonly CommentMember[],
): { text: string; mention: boolean }[] {
  const names = members
    .filter((m) => mentions.includes(m.id))
    .map((m) => `@${m.name}`)
    .sort((a, b) => b.length - a.length);
  if (!names.length) return [{ text: body, mention: false }];
  const out: { text: string; mention: boolean }[] = [];
  let i = 0;
  let plain = "";
  while (i < body.length) {
    const name = names.find((n) => body.startsWith(n, i));
    if (name) {
      if (plain) out.push({ text: plain, mention: false });
      plain = "";
      out.push({ text: name, mention: true });
      i += name.length;
    } else {
      plain += body[i];
      i++;
    }
  }
  if (plain) out.push({ text: plain, mention: false });
  return out;
}
