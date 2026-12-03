import { planForWorkspace } from "@zerocanvas/billing";
import { z } from "zod";
import {
  anthropicKeyStatus,
  removeAnthropicKey,
  saveAnthropicKey,
} from "@/lib/server/anthropic-key";
import { json, readJson, withWorkspace } from "@/lib/server/api";
import { getServerContext } from "@/lib/server/context";

export const dynamic = "force-dynamic";

const body = z.strictObject({ key: z.string().min(1).max(300) });

/** Whether the workspace has its own Anthropic key (never the key itself). */
export const GET = withWorkspace(async (ctx) =>
  json(await anthropicKeyStatus(ctx.repos, planForWorkspace(ctx.workspace))),
);

export const PUT = withWorkspace(async (ctx, request) => {
  const { key } = body.parse(await readJson(request));
  const { env } = await getServerContext();
  const secret = (env as unknown as { INTEGRATIONS_KEY?: string }).INTEGRATIONS_KEY;
  return json(
    await saveAnthropicKey(
      { repos: ctx.repos, plan: planForWorkspace(ctx.workspace), userId: ctx.user.id, secret },
      key,
    ),
  );
});

export const DELETE = withWorkspace(async (ctx) =>
  json(await removeAnthropicKey(ctx.repos, ctx.user.id, planForWorkspace(ctx.workspace))),
);
