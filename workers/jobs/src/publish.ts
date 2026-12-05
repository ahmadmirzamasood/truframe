/**
 * The publish job (PRD F20, F21): a saved version of the project → generated code → the user's
 * GitHub repository. It only runs after a click in the Publish dialog.
 */
import type { githubApp } from "@zerocanvas/integrations";
import { githubLast, githubTarget } from "@zerocanvas/protocol";
import { type BuildDeps, BuildFailed, generate } from "./build.ts";

/** Everything is in memory at once, and a Worker has 128 MB. */
const MAX_ASSETS = 50 * 1024 * 1024;

export type PublishDeps = Omit<BuildDeps, "sandbox" | "sized"> & {
  /** Null where the GitHub App isn't set up. */
  github: Pick<ReturnType<typeof githubApp>, "push"> | null;
};

/** Throws when our side failed: the run is back in the queue and should be retried. */
export async function runPublish(deps: PublishDeps, runId: string): Promise<void> {
  const { publishes, integrations } = deps.repos;
  const run = await publishes.claim(runId);
  if (!run) return;
  try {
    if (!deps.github) throw new Error("The GitHub App isn't set up");
    // Disconnecting also stops a run that was waiting.
    if (!(await integrations.get("github")))
      return await publishes.finish(runId, { error: "DISCONNECTED" });
    const { code, assets } = await generate(deps, run);
    if (assets.reduce((sum, a) => sum + a.size, 0) > MAX_ASSETS)
      return await publishes.finish(runId, { error: "TOO_LARGE" });
    const files: Record<string, string | Uint8Array> = { ...code };
    for (const asset of assets)
      files[asset.path] = new Uint8Array(await new Response(await asset.body()).arrayBuffer());

    const result = await deps.github.push({
      ...githubTarget.parse(run.target),
      message: "Publish from ZeroCanvas",
      files,
      last: run.last && githubLast.parse(run.last),
      acceptedHead: run.acceptedHead ?? undefined,
    });
    if (result.ok) {
      const { sha, url, paths } = result;
      return await publishes.finish(runId, { last: { sha, url, paths } });
    }
    await publishes.finish(runId, {
      error: result.code,
      movedTo: result.code === "BRANCH_MOVED" ? result.head : undefined,
    });
  } catch (e) {
    if (e instanceof BuildFailed) return publishes.finish(runId, { error: e.code });
    await publishes.release(runId);
    throw e;
  }
}
