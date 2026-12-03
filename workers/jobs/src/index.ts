/** Queue consumers (build, publish, export, email, webhooks; P9) and scheduled jobs. */
import { createDb } from "@zerocanvas/db";
import { compactHistory } from "./history.ts";

const workerName = "zerocanvas-jobs" as const;

export default {
  async fetch(): Promise<Response> {
    return Response.json({ worker: workerName, ok: true });
  },
  async queue(batch): Promise<void> {
    // No job types exist yet; ack so nothing lands in the dead-letter queue.
    for (const message of batch.messages) message.ack();
  },
  /** Daily: history retention by plan (P8-3). */
  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(
      compactHistory(createDb(env.DB), env.FILES).then((r) => console.info("History retention", r)),
    );
  },
} satisfies ExportedHandler<Env>;
