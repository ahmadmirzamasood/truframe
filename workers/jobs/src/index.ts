/** Queue consumer (builds now; publish and exports in P9) and scheduled jobs. */
import { createDb, forWorkspace } from "@zerocanvas/db";
import { redactLogs } from "@zerocanvas/protocol";
import { compactHistory } from "./history.ts";
import { handleMessage, type Jobs } from "./queue.ts";
import { resealIntegrations } from "./reseal.ts";

redactLogs();

const workerName = "zerocanvas-jobs" as const;

const jobs = (env: Env): Jobs => ({
  async run(job) {
    const [{ runBuild }, { buildDeps }] = await Promise.all([
      import("./build.ts"),
      import("./build-deps.ts"),
    ]);
    await runBuild(buildDeps(env, job.workspaceId), job.buildId);
  },
  async giveUp(job) {
    const { builds } = forWorkspace(createDb(env.DB), job.workspaceId);
    await builds.finish(job.buildId, { error: "UNAVAILABLE" });
  },
});

export default {
  async fetch(): Promise<Response> {
    return Response.json({ worker: workerName, ok: true });
  },
  async queue(batch, env): Promise<void> {
    await Promise.all(batch.messages.map((m) => handleMessage(m, jobs(env))));
  },
  /** Daily: history retention by plan (P8-3), and key rotation (P9-6). */
  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(
      compactHistory(createDb(env.DB), env.FILES).then((r) => console.info("History retention", r)),
    );
    const { INTEGRATIONS_KEY } = env as Env & { INTEGRATIONS_KEY?: string };
    if (INTEGRATIONS_KEY)
      ctx.waitUntil(
        resealIntegrations(createDb(env.DB), INTEGRATIONS_KEY).then((r) =>
          console.info("Integration keys", r),
        ),
      );
  },
} satisfies ExportedHandler<Env>;
