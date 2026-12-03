/**
 * History (P8-2, PRD F19): revisions grouped into sessions, and what changed between two
 * versions of the document, in words.
 */
import { BREAKPOINT_IDS, childrenOf, type Node, type ProjectDocument } from "@zerocanvas/model";
import type { RevisionView } from "@zerocanvas/protocol";
import { layerLabel } from "./layers-panel.tsx";

/** Revisions further apart than this start a new session. */
export const SESSION_GAP_MS = 30 * 60 * 1000;

export type HistorySession = {
  id: string;
  authorKind: "user" | "agent";
  authors: string[];
  start: number;
  end: number;
  revisions: RevisionView[];
};

/**
 * Groups revisions (newest first) into sessions: a run by the same author kind and people,
 * each within 30 minutes of the next. An agent turn is never merged with a person's edits.
 */
export function groupSessions(revisions: readonly RevisionView[]): HistorySession[] {
  const out: HistorySession[] = [];
  for (const r of revisions) {
    const names = r.authors.map((a) => a.name);
    const last = out.at(-1);
    const sameAuthors =
      last &&
      last.authorKind === r.authorKind &&
      last.authors.join("\u0000") === [...new Set(names)].sort().join("\u0000");
    if (last && sameAuthors && last.start - r.createdAt <= SESSION_GAP_MS) {
      last.revisions.push(r);
      last.start = r.createdAt;
    } else {
      out.push({
        id: r.id,
        authorKind: r.authorKind,
        authors: [...new Set(names)].sort(),
        start: r.createdAt,
        end: r.createdAt,
        revisions: [r],
      });
    }
  }
  return out;
}

export type Change = {
  area: "page" | "layer" | "component" | "variable" | "asset" | "breakpoint" | "settings";
  kind: "added" | "removed" | "changed" | "moved";
  label: string;
  /** Where to look: the layer, and its page in the newer version. */
  nodeId?: string;
  pageId?: string;
};

const same = (a: unknown, b: unknown) =>
  JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, x]) => [k, sortKeys(x)]),
    );
  return v;
}

function owners(doc: ProjectDocument) {
  const parent = new Map<string, string>();
  for (const n of Object.values(doc.nodes)) for (const c of childrenOf(n)) parent.set(c, n.id);
  const pageOfRoot = new Map(doc.pages.map((p) => [p.root, p.id]));
  const pageOf = (id: string) => {
    let at: string | undefined = id;
    while (at && parent.has(at)) at = parent.get(at);
    return at ? pageOfRoot.get(at) : undefined;
  };
  return { parent, pageOf };
}

/** What changed from `a` to `b`, page and layer changes first. At most `max` entries. */
export function compareDocuments(a: ProjectDocument, b: ProjectDocument, max = 200): Change[] {
  const out: Change[] = [];
  const A = owners(a);
  const B = owners(b);
  const pageName = (doc: ProjectDocument, id: string) =>
    doc.pages.find((p) => p.id === id)?.name ?? "a page";

  for (const p of b.pages) {
    const old = a.pages.find((x) => x.id === p.id);
    if (!old) out.push({ area: "page", kind: "added", label: p.name, pageId: p.id });
    else if (!same({ ...old, root: 0 }, { ...p, root: 0 }))
      out.push({
        area: "page",
        kind: "changed",
        label: old.name === p.name ? p.name : `${old.name} → ${p.name}`,
        pageId: p.id,
      });
  }
  for (const p of a.pages)
    if (!b.pages.some((x) => x.id === p.id))
      out.push({ area: "page", kind: "removed", label: p.name });
  const orderA = a.pages.map((p) => p.id).filter((id) => b.pages.some((p) => p.id === id));
  const orderB = b.pages.map((p) => p.id).filter((id) => orderA.includes(id));
  if (orderA.join() !== orderB.join())
    out.push({ area: "page", kind: "moved", label: "Page order" });

  const compRoots = new Set([
    ...Object.values(a.components).map((c) => c.root),
    ...Object.values(b.components).map((c) => c.root),
  ]);
  const pageRoots = new Set([...a.pages, ...b.pages].map((p) => p.root));
  const where = (doc: ProjectDocument, pageId: string | undefined) =>
    pageId ? ` on ${pageName(doc, pageId)}` : "";
  const layerChange = (n: Node, kind: Change["kind"], doc: ProjectDocument, pageId?: string) => ({
    area: "layer" as const,
    kind,
    label: `${layerLabel(n)}${where(doc, pageId)}`,
    nodeId: n.id,
    pageId,
  });
  // Added and removed branches count once, by their top layer.
  for (const n of Object.values(b.nodes)) {
    if (pageRoots.has(n.id) || compRoots.has(n.id)) continue;
    const old = a.nodes[n.id];
    const pageId = B.pageOf(n.id);
    if (!old) {
      const p = B.parent.get(n.id);
      if (!p || a.nodes[p]) out.push(layerChange(n, "added", b, pageId));
      continue;
    }
    if (A.parent.get(n.id) !== B.parent.get(n.id) || A.pageOf(n.id) !== pageId)
      out.push(layerChange(n, "moved", b, pageId));
    const strip = (x: Node) => ({ ...x, children: [] });
    if (!same(strip(old), strip(n))) out.push(layerChange(n, "changed", b, pageId));
  }
  for (const n of Object.values(a.nodes)) {
    if (b.nodes[n.id] || pageRoots.has(n.id) || compRoots.has(n.id)) continue;
    const p = A.parent.get(n.id);
    if (!p || b.nodes[p]) out.push(layerChange(n, "removed", a, A.pageOf(n.id)));
  }
  // Reordered children within the same parent.
  for (const n of Object.values(b.nodes)) {
    const old = a.nodes[n.id];
    if (!old) continue;
    const kept = childrenOf(old).filter((c) => childrenOf(n).includes(c));
    const now = childrenOf(n).filter((c) => kept.includes(c));
    if (kept.join() !== now.join())
      out.push({
        ...layerChange(n, "changed", b, B.pageOf(n.id)),
        label: `Order inside ${layerLabel(n)}`,
      });
  }

  const record = <T extends { id: string; name: string }>(
    area: Change["area"],
    from: Record<string, T>,
    to: Record<string, T>,
  ) => {
    for (const x of Object.values(to)) {
      const old = from[x.id];
      if (!old) out.push({ area, kind: "added", label: x.name });
      else if (!same(old, x)) out.push({ area, kind: "changed", label: x.name });
    }
    for (const x of Object.values(from))
      if (!to[x.id]) out.push({ area, kind: "removed", label: x.name });
  };
  // A component's layers count as the component changing.
  const componentTree = (doc: ProjectDocument) =>
    Object.fromEntries(
      Object.values(doc.components).map((c) => {
        const nodes: Node[] = [];
        const stack = [c.root];
        while (stack.length) {
          const n = doc.nodes[stack.pop() as string];
          if (!n) continue;
          nodes.push(n);
          stack.push(...childrenOf(n));
        }
        return [c.id, { ...c, nodes }];
      }),
    );
  record("component", componentTree(a), componentTree(b));
  record("variable", a.variables, b.variables);
  record("asset", a.assets, b.assets);
  for (const bp of BREAKPOINT_IDS) {
    const wa = a.breakpoints[bp]?.width;
    const wb = b.breakpoints[bp]?.width;
    if (wa === wb) continue;
    const name = bp[0]?.toUpperCase() + bp.slice(1);
    out.push({
      area: "breakpoint",
      kind: wa === undefined ? "added" : wb === undefined ? "removed" : "changed",
      label: wb === undefined || wa === undefined ? name : `${name} ${wa} → ${wb}`,
    });
  }
  if (!same(a.settings, b.settings))
    out.push({
      area: "settings",
      kind: "changed",
      label: `Language ${a.settings.lang} → ${b.settings.lang}`,
    });

  const rank: Record<Change["area"], number> = {
    page: 0,
    layer: 1,
    component: 2,
    variable: 3,
    asset: 4,
    breakpoint: 5,
    settings: 6,
  };
  return out.sort((x, y) => rank[x.area] - rank[y.area]).slice(0, max);
}
