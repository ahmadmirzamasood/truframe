/**
 * The compiler and Loro for the build job. Imported lazily, so unit tests (Node) never load the
 * `.wasm` module and the scheduled job doesn't pay for it.
 */
import { compile, loadWorkerCompiler } from "@zerocanvas/compiler-wasm/worker";
import { loroToDocument } from "@zerocanvas/crdt";
import { createDb, forWorkspace } from "@zerocanvas/db";
import { githubApp, githubConfig } from "@zerocanvas/integrations";
import { LoroDoc } from "loro-crdt";
import type { BuildDeps } from "./build.ts";
import { localBuild } from "./local-sandbox.ts";
import type { PublishDeps } from "./publish.ts";

export function buildDeps(env: Env, workspaceId: string): BuildDeps {
  loadWorkerCompiler();
  const local =
    env.ZEROCANVAS_ENV === "local" &&
    (env as { ZEROCANVAS_BUILD_MOCK?: string }).ZEROCANVAS_BUILD_MOCK === "1";
  return {
    repos: forWorkspace(createDb(env.DB), workspaceId),
    files: env.FILES,
    sandbox: (buildId) =>
      local
        ? { build: localBuild }
        : (env.BUILD_SANDBOX.getByName(buildId) as unknown as ReturnType<BuildDeps["sandbox"]>),
    openSnapshot(bytes) {
      const doc = new LoroDoc();
      doc.import(bytes);
      return loroToDocument(doc);
    },
    compile,
    sized: (body, size) => body.pipeThrough(new FixedLengthStream(size)),
  };
}

export function publishDeps(env: Env, workspaceId: string): PublishDeps {
  const config = githubConfig(env as unknown as Record<string, unknown>);
  return { ...buildDeps(env, workspaceId), github: config && githubApp(config) };
}
