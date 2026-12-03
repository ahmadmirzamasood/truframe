import { childrenOf, type ProjectDocument, templateDocument } from "@zerocanvas/model";
import { applyTransaction, type Op } from "@zerocanvas/ops";
import type { CommentThreadView } from "@zerocanvas/protocol";
import { describe, expect, it } from "vitest";
import {
  bodyParts,
  insertMention,
  mentionAt,
  mentionedIds,
  mentionMatches,
  offsetIn,
  pinBreakpoint,
  pinNumbers,
  pinPoint,
  resolveAnchor,
  visibleThreads,
} from "./comments.ts";

const PROJECT = "0190f5d6-8f0e-7c3a-9b1e-2f4a5b6c7d8e";
const limits = { pagesPerProject: 50 };

function apply(doc: ProjectDocument, ops: Op[]) {
  const r = applyTransaction(doc, ops, limits);
  if (!r.ok) throw new Error(r.error.message);
  return r;
}

const landing = () => templateDocument("landing", { projectId: PROJECT, framework: "nextjs" });

const thread = (over: Partial<CommentThreadView>): CommentThreadView => ({
  id: "t1",
  pageId: "x",
  nodeId: null,
  breakpoint: "desktop",
  x: 0.5,
  y: 0.5,
  createdAt: 1,
  updatedAt: 1,
  resolvedAt: null,
  resolvedBy: null,
  comments: [],
  ...over,
});

describe("comment anchors survive node moves (P8-1 done-when)", () => {
  it("stay on a layer moved into another section, and the pin follows its new box", () => {
    let doc = landing();
    const page = doc.pages[0];
    if (!page) throw new Error("no page");
    const sections = childrenOf(doc.nodes[page.root] as never);
    const [first, second] = sections;
    const heading = Object.values(doc.nodes).find((n) => n.tag === "h1");
    if (!first || !second || !heading) throw new Error("template changed");
    const anchor = { pageId: page.id, nodeId: heading.id };
    expect(resolveAnchor(doc, anchor)).toEqual({
      status: "attached",
      pageId: page.id,
      nodeId: heading.id,
    });

    doc = apply(doc, [{ op: "moveNode", nodeId: heading.id, parentId: second, index: 0 }]).doc;
    expect(resolveAnchor(doc, anchor)).toEqual({
      status: "attached",
      pageId: page.id,
      nodeId: heading.id,
    });
    // The offset is relative to the layer, so the pin moves with it.
    const offset = offsetIn({ x: 100, y: 50, width: 400, height: 100 }, { x: 200, y: 75 });
    expect(offset).toEqual({ x: 0.25, y: 0.25 });
    expect(pinPoint({ x: 40, y: 900, width: 800, height: 60 }, offset)).toEqual({ x: 240, y: 915 });
  });

  it("follow a layer moved onto another page", () => {
    let doc = landing();
    const home = doc.pages[0];
    const heading = Object.values(doc.nodes).find((n) => n.tag === "h1");
    if (!home || !heading) throw new Error("template changed");
    doc = apply(doc, [
      {
        op: "addPage",
        index: 1,
        page: {
          id: "about",
          name: "About",
          path: "/about",
          seo: { title: "", description: "", ogImage: null, noindex: false },
          root: "about-body",
        },
        nodes: [
          {
            id: "about-body",
            type: "frame",
            name: "Body",
            tag: "main",
            style: { desktop: {} },
            children: [],
          },
        ],
      },
      { op: "moveNode", nodeId: heading.id, parentId: "about-body", index: 0 },
    ]).doc;
    expect(resolveAnchor(doc, { pageId: home.id, nodeId: heading.id })).toEqual({
      status: "attached",
      pageId: "about",
      nodeId: heading.id,
    });
  });

  it("become detached when the layer is deleted, and re-attach on undo", () => {
    const doc = landing();
    const heading = Object.values(doc.nodes).find((n) => n.tag === "h1");
    const page = doc.pages[0];
    if (!heading || !page) throw new Error("template changed");
    const anchor = { pageId: page.id, nodeId: heading.id };
    const deleted = apply(doc, [{ op: "deleteNode", nodeId: heading.id }]);
    expect(resolveAnchor(deleted.doc, anchor)).toEqual({ status: "detached", reason: "layer" });
    const undone = apply(deleted.doc, deleted.inverse).doc;
    expect(resolveAnchor(undone, anchor).status).toBe("attached");
  });

  it("page comments detach with their page; pins fall back to Desktop", () => {
    const doc = landing();
    expect(resolveAnchor(doc, { pageId: "nope", nodeId: null })).toEqual({
      status: "detached",
      reason: "page",
    });
    const noMobile = apply(doc, [{ op: "setBreakpoint", breakpoint: "mobile", width: null }]).doc;
    expect(pinBreakpoint(noMobile, "mobile")).toBe("desktop");
    expect(pinBreakpoint(doc, "mobile")).toBe("mobile");
  });

  it("clamps offsets into the box", () => {
    expect(offsetIn({ x: 0, y: 0, width: 10, height: 10 }, { x: -5, y: 30 })).toEqual({
      x: 0,
      y: 1,
    });
    expect(offsetIn({ x: 0, y: 0, width: 0, height: 0 }, { x: 5, y: 5 })).toEqual({ x: 0, y: 0 });
  });
});

describe("thread lists", () => {
  it("filters open/resolved and numbers pins by creation", () => {
    const doc = landing();
    const page = doc.pages[0]?.id as string;
    const threads = [
      thread({ id: "b", pageId: page, createdAt: 2 }),
      thread({ id: "a", pageId: page, createdAt: 1, resolvedAt: 5 }),
    ];
    expect(visibleThreads(doc, threads, "open").map((v) => v.thread.id)).toEqual(["b"]);
    expect(visibleThreads(doc, threads, "resolved").map((v) => v.thread.id)).toEqual(["a"]);
    expect([...pinNumbers(threads)]).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
  });
});

describe("mentions", () => {
  const members = [
    { id: "u1", name: "Ann Lee" },
    { id: "u2", name: "Bo" },
  ];

  it("finds the @query before the caret, completes it and keeps only names still in the text", () => {
    expect(mentionAt("Hi @an", 6)).toEqual({ query: "an", start: 3 });
    expect(mentionAt("mail@example", 12)).toBeNull();
    expect(mentionMatches(members, "le").map((m) => m.id)).toEqual(["u1"]);
    expect(mentionMatches(members, "").length).toBe(2);
    const done = insertMention("Hi @an!", 6, "Ann Lee");
    expect(done).toEqual({ text: "Hi @Ann Lee !", caret: 12 });
    expect(mentionedIds("Hi @Ann Lee, and @Bo", members)).toEqual(["u1", "u2"]);
    expect(mentionedIds("Hi Ann", members)).toEqual([]);
  });

  it("splits a body into text and mentions, as plain text", () => {
    expect(bodyParts("Hey @Bo, <b>look</b>", ["u2"], members)).toEqual([
      { text: "Hey ", mention: false },
      { text: "@Bo", mention: true },
      { text: ", <b>look</b>", mention: false },
    ]);
    expect(bodyParts("Hey @Bo", [], members)).toEqual([{ text: "Hey @Bo", mention: false }]);
  });
});
