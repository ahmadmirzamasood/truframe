import { withWorkspace } from "@/lib/server/api";
import { connectGitHub } from "@/lib/server/github";
import { githubDeps } from "@/lib/server/github-deps";

export const dynamic = "force-dynamic";

export const GET = withWorkspace(async (ctx, request) =>
  connectGitHub(ctx, await githubDeps(), request),
);
