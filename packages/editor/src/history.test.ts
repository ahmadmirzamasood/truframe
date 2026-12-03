import { type ProjectDocument, templateDocument } from "@zerocanvas/model";
import { applyTransaction, type Op } from "@zerocanvas/ops";
import type { RevisionView } from "@zerocanvas/protocol";
import { describe, expect, it } from "vitest";
import { compareDocuments, groupSessions, SESSION_GAP_MS } from "./history.ts";

const PROJECT = "0190f5d6-8f0e-7c3a-9b1e-2f4a5b6c7d8e";
const landing = () => templateDocument("landing", { projectId: PROJECT, framework: "nextjs" });
function apply(doc: ProjectDocument, ops: Op[]) {
  const r = applyTransaction(doc, ops, { pagesPerProject: 50 });
  if (!r.ok) throw new Error(r.error.message);
  return r.doc;
}

const rev = (
  id: string,
  at: number,
  kind: "user" | "agent" = "user",
  who = "Ann",
): RevisionView => ({
  id,
  createdAt: at,
  authorKind: kind,
  authors: [{ id: who, name: who }],
  changeCount: 1,
  summary: null,
  name: null,
});

describe("groupSessions", () => {
  it("joins nearby revisions by the same people, never an agent turn with a person's edits", () => {
    const t = 10 * SESSION_GAP_MS;
    const sessions = groupSessions([
      rev("r6", t),
      rev("r5", t - 60_000),
      rev("r4", t - 120_000, "agent"),
      rev("r3", t - 180_000),
      rev("r2", t - 180_000 - SESSION_GAP_MS - 1),
      rev("r1", t - 180_000 - SESSION_GAP_MS - 2, "user", "Bo"),
    ]);
    expect(sessions.map((s) => s.revisions.map((r) => r.id))).toEqual([
      ["r6", "r5"],
      ["r4"],
      ["r3"],
      ["r2"],
      ["r1"],
    ]);
    expect(sessions[0]).toMatchObject({
      authorKind: "user",
      authors: ["Ann"],
      end: t,
      start: t - 60_000,
    });
  });
});

describe("compareDocuments", () => {
  it("lists added, removed, moved and changed layers, pages and settings", () => {
    const a = landing();
    const root = a.pages[0]?.root as string;
    const h1 = Object.values(a.nodes).find((n) => n.tag === "h1");
    const sections = (a.nodes[root] as { children: string[] }).children;
    if (!h1 || sections.length < 2) throw new Error("template changed");
    const b = apply(a, [
      { op: "moveNode", nodeId: h1.id, parentId: sections[1] as string, index: 0 },
      { op: "setProp", nodeId: h1.id, breakpoint: "mobile", key: "fontSize", value: 20 },
      { op: "deleteNode", nodeId: sections[2] as string },
      {
        op: "insertNodes",
        parentId: root,
        index: 0,
        nodes: [
          {
            id: "new-box",
            type: "frame",
            name: "New box",
            tag: "div",
            style: { desktop: {} },
            children: ["new-text"],
          },
          {
            id: "new-text",
            type: "text",
            name: "",
            tag: "p",
            style: { desktop: {} },
            content: [{ text: "Hi" }],
          },
        ],
      },
      { op: "updatePage", pageId: a.pages[0]?.id as string, fields: { name: "Start" } },
      { op: "setSettings", settings: { lang: "de" } },
    ]);
    const changes = compareDocuments(a, b);
    const brief = changes.map((c) => `${c.area} ${c.kind}: ${c.label}`);
    expect(brief).toContain("page changed: Home → Start");
    expect(brief).toContain("layer added: New box on Start");
    // The new box's text is part of the added branch, not listed again.
    expect(brief.some((x) => x.includes("Hi"))).toBe(false);
    expect(brief.filter((x) => x.startsWith("layer moved:"))).toHaveLength(1);
    expect(brief.filter((x) => x.startsWith("layer removed:"))).toHaveLength(1);
    expect(brief).toContain("settings changed: Language en → de");
    expect(changes.find((c) => c.kind === "moved")?.nodeId).toBe(h1.id);
    expect(compareDocuments(a, a)).toEqual([]);
  });
});
