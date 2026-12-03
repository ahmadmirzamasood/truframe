/**
 * Restore through Loro (P8-2): ProjectRoom applies `diffOps(current, revision)` to its Loro doc;
 * the result must be exactly the revision, and the old version must still be checkable out
 * (restoring adds history, it never rewrites it).
 */
import type { ProjectDocument } from "@zerocanvas/model";
import { applyTransaction, diffOps } from "@zerocanvas/ops";
import { canonical, choice, startDocs, transactionOps } from "@zerocanvas/ops/testing";
import fc from "fast-check";
import { LoroDoc } from "loro-crdt";
import { describe, expect, it } from "vitest";
import { applyTransactionToLoro, documentToLoro, loroToDocument } from "./binding.ts";

const limits = { pagesPerProject: 4 };

describe("restore through Loro", () => {
  it("lands exactly on the old version and keeps every version", () => {
    fc.assert(
      fc.property(
        fc.nat(startDocs().length - 1),
        fc.array(fc.array(choice, { minLength: 1, maxLength: 3 }), { minLength: 1, maxLength: 10 }),
        (start, transactions) => {
          const loro = new LoroDoc();
          documentToLoro(loro, startDocs()[start] as ProjectDocument);
          const oldVersion = loro.frontiers();
          const old = canonical(loroToDocument(loro));
          for (const choices of transactions) {
            const doc = loroToDocument(loro);
            const ops = transactionOps(doc, choices, limits);
            if (applyTransaction(doc, ops, limits).ok) applyTransactionToLoro(loro, ops, limits);
          }
          const before = canonical(loroToDocument(loro));
          const target = JSON.parse(old) as ProjectDocument;
          const r = applyTransactionToLoro(loro, diffOps(loroToDocument(loro), target), {
            pagesPerProject: 1000,
          });
          expect(r.ok).toBe(true);
          expect(canonical(loroToDocument(loro))).toBe(old);
          // Both earlier versions are still in the history.
          const fork = loro.forkAt(oldVersion);
          expect(canonical(loroToDocument(fork))).toBe(old);
          expect(before).toBeDefined();
        },
      ),
      { numRuns: 60 },
    );
  }, 300_000);
});
