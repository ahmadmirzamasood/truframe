/** Queue consumers (build, publish, export, email, webhooks; P9) and scheduled jobs. */
import { createDb } from "@zerocanvas/db";
import { redactLogs } from "@zerocanvas/protocol";
import { compactHistory } from "./history.ts";
import { resealIntegrations } from "./reseal.ts";

redactLogs();

const workerName = "zerocanvas-jobs" as const;

export default {
  async fetch(): Promise<Response> {
    return Response.json({ worker: workerName, ok: true });
  },
  async queue(batch): Promise<void> {
    // No job types exist yet; ack so nothing lands in the dead-letter queue.
    for (const message of batch.messages) message.ack();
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
