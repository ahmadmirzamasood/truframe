import { describe, expect, it } from "vitest";
import { commentReplyInput, newCommentThreadInput } from "./comments.ts";

describe("comment inputs", () => {
  const anchor = { pageId: "home", nodeId: "hero", breakpoint: "mobile", x: 0.2, y: 1 };

  it("trims bodies, normalizes newlines and defaults mentions", () => {
    expect(newCommentThreadInput.parse({ ...anchor, body: "  Hi\r\nthere\t " })).toEqual({
      ...anchor,
      body: "Hi\nthere",
      mentions: [],
    });
  });

  it("refuses empty, oversized and control-character bodies, and bad anchors", () => {
    const bad = (body: string) => commentReplyInput.safeParse({ body }).success;
    expect(bad("   ")).toBe(false);
    expect(bad("x".repeat(5001))).toBe(false);
    expect(bad(`a${String.fromCharCode(0)}b`)).toBe(false);
    expect(bad(`a${String.fromCharCode(27)}[31m`)).toBe(false);
    expect(newCommentThreadInput.safeParse({ ...anchor, x: 1.5, body: "x" }).success).toBe(false);
    expect(newCommentThreadInput.safeParse({ ...anchor, nodeId: "../x", body: "x" }).success).toBe(
      false,
    );
    expect(commentReplyInput.safeParse({ body: "x", mentions: Array(21).fill("u") }).success).toBe(
      false,
    );
  });
});
