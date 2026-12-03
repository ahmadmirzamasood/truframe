/**
 * Property test (P8-2): `diffOps(a, b)` applied to `a` as one transaction gives exactly `b`,
 * for documents that drifted apart from a common start (the restore case) and for unrelated
 * documents (every page, layer and component replaced).
 */
import { type ProjectDocument, validateDocument } from "@zerocanvas/model";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyTransaction } from "./apply.ts";
import { diffOps } from "./diff.ts";
import { type Choice, choice, startDocs, transactionOps } from "./generator.ts";
import { canonical } from "./testing.ts";

const RUNS = Number(process.env.OPS_PROPERTY_RUNS ?? 300);
const limits = { pagesPerProject: 4 };

function drift(doc: ProjectDocument, transactions: Choice[][]): ProjectDocument {
  for (const choices of transactions) {
    const r = applyTransaction(doc, transactionOps(doc, choices, limits), limits);
    if (r.ok) doc = r.doc;
  }
  return doc;
}

function expectDiffWorks(a: ProjectDocument, b: ProjectDocument) {
  const ops = diffOps(a, b);
  if (canonical(a) === canonical(b)) expect(ops).toEqual([]);
  // Restoring may need more pages than the plan allows only if `b` already had them.
  const r = applyTransaction(a, ops, { pagesPerProject: 1000 });
  if (!r.ok)
    throw new Error(
      `${r.error.message} (op ${r.error.opIndex}: ${JSON.stringify(ops[r.error.opIndex ?? 0])})`,
    );
  expect(canonical(r.doc)).toBe(canonical(b));
  expect(validateDocument(r.doc).ok).toBe(true);
  // And the restore itself is undoable: its inverse brings `a` back.
  const undo = applyTransaction(r.doc, r.inverse, { pagesPerProject: 1000 });
  expect(undo.ok && canonical(undo.doc)).toBe(canonical(a));
}

const history = fc.array(fc.array(choice, { minLength: 1, maxLength: 3 }), {
  minLength: 0,
  maxLength: 15,
});

describe("diffOps", () => {
  it(`turns a document into an earlier or later version of itself (${RUNS} runs)`, () => {
    fc.assert(
      fc.property(fc.nat(startDocs().length - 1), history, history, (start, x, y) => {
        const base = startDocs()[start] as ProjectDocument;
        const a = drift(base, x);
        const b = drift(a, y);
        expectDiffWorks(a, b); // forward
        expectDiffWorks(b, a); // restore
        expectDiffWorks(base, b);
      }),
      { numRuns: RUNS },
    );
  }, 300_000);

  it("turns any start document into any other", () => {
    const docs = startDocs();
    // Same project: the id and framework never change between revisions.
    for (const a of docs)
      for (const b of docs) expectDiffWorks(a, { ...b, id: a.id, framework: a.framework });
  });

  it("is empty for equal documents", () => {
    const doc = startDocs()[0] as ProjectDocument;
    expect(diffOps(doc, structuredClone(doc))).toEqual([]);
  });
});
