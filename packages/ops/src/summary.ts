/**
 * Plain-language revision summaries (P8-2): what a group of transactions did, counted by kind,
 * e.g. "Styled 4 layers, added 2 layers, renamed 1 page".
 */
import type { Op } from "./ops.ts";

export type OpCounts = Partial<Record<SummaryKind, number>>;

const KINDS = {
  added: ["Added", "layer", "layers"],
  deleted: ["Deleted", "layer", "layers"],
  moved: ["Moved", "layer", "layers"],
  styled: ["Styled", "layer", "layers"],
  edited: ["Edited", "layer", "layers"],
  instances: ["Changed", "instance", "instances"],
  pages: ["Changed", "page", "pages"],
  components: ["Changed", "component", "components"],
  variables: ["Changed", "variable", "variables"],
  assets: ["Changed", "asset", "assets"],
  breakpoints: ["Changed", "breakpoint", "breakpoints"],
  settings: ["Changed", "setting", "settings"],
} as const;
export type SummaryKind = keyof typeof KINDS;

function kindOf(op: Op): { kind: SummaryKind; n: number } {
  switch (op.op) {
    case "insertNodes":
      return { kind: "added", n: op.nodes.length };
    case "deleteNode":
      return { kind: "deleted", n: 1 };
    case "moveNode":
      return { kind: "moved", n: 1 };
    case "setProp":
    case "resetProp":
      return { kind: "styled", n: 1 };
    case "setNodeFields":
      return { kind: "edited", n: 1 };
    case "setInstanceOverride":
      return { kind: "instances", n: 1 };
    case "addPage":
    case "deletePage":
    case "updatePage":
    case "movePage":
      return { kind: "pages", n: 1 };
    case "upsertVariable":
    case "deleteVariable":
      return { kind: "variables", n: 1 };
    case "addComponent":
    case "updateComponent":
    case "deleteComponent":
      return { kind: "components", n: 1 };
    case "upsertAsset":
    case "deleteAsset":
      return { kind: "assets", n: 1 };
    case "setBreakpoint":
      return { kind: "breakpoints", n: 1 };
    case "setSettings":
      return { kind: "settings", n: 1 };
  }
}

/**
 * Adds a transaction's ops to `counts`. Ops on the same layer and kind count once per
 * transaction (ten style props on one layer is "styled 1 layer").
 */
export function countOps(ops: readonly Op[], counts: OpCounts = {}): OpCounts {
  const seen = new Set<string>();
  for (const op of ops) {
    const { kind, n } = kindOf(op);
    const target =
      "nodeId" in op
        ? op.nodeId
        : "pageId" in op
          ? op.pageId
          : "componentId" in op
            ? op.componentId
            : null;
    if (target) {
      const k = `${kind}:${target}`;
      if (seen.has(k)) continue;
      seen.add(k);
    }
    counts[kind] = (counts[kind] ?? 0) + n;
  }
  return counts;
}

/** "Styled 4 layers, added 2 layers" (largest first, at most three parts). */
export function describeCounts(counts: OpCounts): string | null {
  const parts = (Object.entries(counts) as [SummaryKind, number][])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([kind, n], i) => {
      const [verb, one, many] = KINDS[kind];
      const text = `${verb} ${n} ${n === 1 ? one : many}`;
      return i === 0 ? text : text[0]?.toLowerCase() + text.slice(1);
    });
  return parts.length ? parts.join(", ") : null;
}
