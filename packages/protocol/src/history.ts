import type { CommentMember } from "./comments.ts";

/** One History revision as the app returns it (P8-2). */
export type RevisionView = {
  id: string;
  createdAt: number;
  authorKind: "user" | "agent";
  authors: CommentMember[];
  changeCount: number;
  summary: string | null;
};
