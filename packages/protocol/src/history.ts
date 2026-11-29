import { z } from "zod";
import type { CommentMember } from "./comments.ts";

/** One History revision as the app returns it (P8-2). */
export type RevisionView = {
  id: string;
  createdAt: number;
  authorKind: "user" | "agent";
  authors: CommentMember[];
  changeCount: number;
  summary: string | null;
  /** Named versions (P8-3) are kept by retention within the plan. */
  name: string | null;
};

/** What the plan keeps; `namedVersions` null = unlimited. */
export type HistoryLimits = { historyDays: number; namedVersions: number | null };

/** Name a revision (1–80 characters), or `null` to unname it. */
export const revisionNameInput = z.strictObject({
  name: z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1, "Give the version a name.").max(80, "Keep names under 80 characters."))
    .nullable(),
});
