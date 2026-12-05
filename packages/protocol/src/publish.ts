/** Publishing to GitHub (P9-4) and Vercel (P9-5). */
import { z } from "zod";

export const githubPublishInput = z.strictObject({
  revisionId: z.uuid(),
  repoId: z.int().positive(),
  branch: z.string().min(1, "Add a branch.").max(200),
  /** The head of a branch someone else changed, once the user agreed to build on it. */
  acceptedHead: z
    .string()
    .regex(/^[0-9a-f]{40}$/)
    .optional(),
});
export type GitHubPublishInput = z.infer<typeof githubPublishInput>;

/** What the app stores for the publish job, which parses it again. */
export const githubTarget = z.object({
  repo: z.object({ id: z.number(), installationId: z.number() }),
  login: z.string(),
  branch: z.string(),
});
export const githubLast = z.object({ sha: z.string(), paths: z.array(z.string()) });

/** The latest run, as the Publish dialog shows it. */
export type PublishRun =
  | { state: "running" }
  | { state: "done"; url: string; at: string }
  | { state: "failed"; message: string; movedTo: string | null };

export type GitHubPublishStatus = {
  /** Pro. */
  allowed: boolean;
  /** Whether this server has a GitHub App. */
  available: boolean;
  account: { login: string; repos: { id: number; name: string; branch: string }[] } | null;
  target: { repoId: number; branch: string } | null;
  run: PublishRun | null;
};

const PUBLISH_ERRORS: Record<string, string> = {
  REVISION_MISSING: "That version of the project isn't available anymore. Try again.",
  ASSET_MISSING: "An image used on the site is missing. Replace it, then try again.",
  TOO_LARGE: "The site's images add up to more than 50 MB. Use smaller images, then try again.",
  BRANCH_MOVED: "This branch has changes that ZeroCanvas didn't make.",
  NO_ACCESS:
    "ZeroCanvas can't write to that repository anymore. Reconnect GitHub and choose it again.",
  BAD_BRANCH: "That branch name doesn't work on GitHub. Use letters, numbers, - and /.",
  DISCONNECTED: "The account was disconnected. Connect it again, then publish.",
};
export const publishErrorMessage = (code: string | null): string =>
  PUBLISH_ERRORS[code ?? ""] ?? "Publishing isn't working right now. Try again in a few minutes.";
