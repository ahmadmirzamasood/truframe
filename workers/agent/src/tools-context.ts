/**
 * Tool callbacks that need the compiler and Browser Rendering. Imported lazily by the session,
 * so unit tests (Node) never load the `.wasm` module.
 */
import type { ToolContext } from "@zerocanvas/agent-tools";
import { type CompileOutput, compile, loadWorkerCompiler } from "@zerocanvas/compiler-wasm/worker";
import { createDb, forWorkspace } from "@zerocanvas/db";
import type { ProjectDocument } from "@zerocanvas/model";
import type { RoomClaims } from "@zerocanvas/protocol";
import { browserShooter } from "./browser.ts";
import { openComments } from "./comments.ts";
import { base64, takeScreenshot } from "./screenshot.ts";

const MAX_INLINE_ASSET_BYTES = 4 * 1024 * 1024;

export function toolContext(env: Env, claims: RoomClaims) {
  loadWorkerCompiler();
  return (doc: ProjectDocument): Omit<Partial<ToolContext>, "doc"> => {
    let output: CompileOutput | null = null;
    const compiled = () => {
      output ??= compile(doc);
      return output;
    };
    return {
      files: async () => compiled().files,
      comments: () => openComments(forWorkspace(createDb(env.DB), claims.ws), claims.pid),
      screenshot: async (input) => {
        const urls = new Map<string, string>();
        for (const asset of Object.values(doc.assets)) {
          // Workspace prefix added here, as everywhere: a document can't name another tenant's keys.
          const obj = await env.FILES.get(`ws/${claims.ws}/${asset.key}`);
          if (!obj || obj.size > MAX_INLINE_ASSET_BYTES) continue;
          urls.set(
            asset.id,
            `data:${asset.mime};base64,${base64(new Uint8Array(await obj.arrayBuffer()))}`,
          );
        }
        return takeScreenshot(
          browserShooter(env.BROWSER),
          doc,
          compiled(),
          input,
          (id) => urls.get(id) ?? null,
        );
      },
    };
  };
}
