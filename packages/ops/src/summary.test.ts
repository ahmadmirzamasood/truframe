import { describe, expect, it } from "vitest";
import { countOps, describeCounts } from "./summary.ts";

describe("revision summaries", () => {
  it("counts layers once per transaction and kind, and describes the biggest changes", () => {
    const counts = countOps([
      { op: "setProp", nodeId: "a", breakpoint: "desktop", key: "gap", value: 4 },
      { op: "setProp", nodeId: "a", breakpoint: "mobile", key: "gap", value: 2 },
      { op: "setProp", nodeId: "b", breakpoint: "desktop", key: "gap", value: 4 },
      { op: "moveNode", nodeId: "a", parentId: "p", index: 0 },
    ]);
    countOps([{ op: "setProp", nodeId: "a", breakpoint: "desktop", key: "gap", value: 8 }], counts);
    expect(counts).toEqual({ styled: 3, moved: 1 });
    expect(describeCounts(counts)).toBe("Styled 3 layers, moved 1 layer");
    expect(describeCounts({})).toBeNull();
    expect(describeCounts({ added: 1, deleted: 2, pages: 3, settings: 1 })).toBe(
      "Changed 3 pages, deleted 2 layers, added 1 layer",
    );
  });
});
