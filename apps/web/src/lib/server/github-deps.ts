import "server-only";
import { githubApp, githubConfig } from "@zerocanvas/integrations";
import { getServerContext } from "./context";
import type { ConnectDeps } from "./github";
import { jobQueue } from "./jobs";

export async function githubDeps(): Promise<ConnectDeps & { queue: ReturnType<typeof jobQueue> }> {
  const { env, authEnv } = await getServerContext();
  const vars = env as unknown as Record<string, string | undefined>;
  const config = githubConfig(vars);
  return {
    github: config && githubApp(config),
    appUrl: new URL(authEnv.BETTER_AUTH_URL).origin,
    secret: vars.INTEGRATIONS_KEY,
    queue: jobQueue(env),
  };
}
