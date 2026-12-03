import "server-only";
import { featureFor, type PlanId } from "@zerocanvas/billing";
import type { WorkspaceRepos } from "@zerocanvas/db";
import { looksLikeAnthropicKey, sealSecret } from "@zerocanvas/integrations";
import { ApiFailure } from "./api";

/**
 * The workspace's own Anthropic key (Pro, BILLING §2): agent turns on it use no credits.
 * Write-only: the key is sealed before it is stored and is never returned, only its last four
 * characters. Connecting and removing it are audit-logged.
 */
export type KeyStatus = { configured: boolean; last4: string | null; allowed: boolean };

export async function anthropicKeyStatus(repos: WorkspaceRepos, plan: PlanId): Promise<KeyStatus> {
  const row = await repos.integrations.get("anthropic");
  const last4 = typeof row?.meta?.last4 === "string" ? row.meta.last4 : null;
  return { configured: row !== null, last4, allowed: featureFor(plan, "byoAnthropicKey") };
}

export async function saveAnthropicKey(
  input: { repos: WorkspaceRepos; plan: PlanId; userId: string; secret: string | undefined },
  key: string,
): Promise<KeyStatus> {
  if (!featureFor(input.plan, "byoAnthropicKey"))
    throw new ApiFailure("PLAN_REQUIRED", "Using your own Anthropic key is part of Pro.", 403);
  if (!input.secret)
    throw new ApiFailure(
      "INTEGRATION_UNAVAILABLE",
      "Keys can't be stored in this environment yet.",
      503,
    );
  if (!looksLikeAnthropicKey(key))
    throw new ApiFailure(
      "INVALID_INPUT",
      "That doesn't look like an Anthropic API key (sk-ant-…).",
      400,
    );
  const workspaceId = input.repos.workspaceId;
  const encryptedToken = await sealSecret(key, input.secret, {
    workspaceId,
    provider: "anthropic",
  });
  await input.repos.integrations.put("anthropic", {
    encryptedToken,
    meta: { last4: key.slice(-4) },
  });
  await input.repos.audit.record({
    actorUserId: input.userId,
    action: "integration.connect",
    targetType: "integration",
    targetId: "anthropic",
  });
  return { configured: true, last4: key.slice(-4), allowed: true };
}

export async function removeAnthropicKey(
  repos: WorkspaceRepos,
  userId: string,
  plan: PlanId,
): Promise<KeyStatus> {
  if (await repos.integrations.remove("anthropic"))
    await repos.audit.record({
      actorUserId: userId,
      action: "integration.disconnect",
      targetType: "integration",
      targetId: "anthropic",
    });
  return { configured: false, last4: null, allowed: featureFor(plan, "byoAnthropicKey") };
}
