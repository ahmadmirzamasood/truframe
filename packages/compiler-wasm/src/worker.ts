/**
 * Compiler entry for Cloudflare Workers (agent, MCP): wrangler bundles the `.wasm` as a
 * compiled module (its default `CompiledWasm` rule), so no fetch or file read is needed.
 */
import wasm from "../pkg/compiler_bg.wasm";
import { initCompiler } from "./index.ts";

export * from "./index.ts";

export function loadWorkerCompiler(): void {
  initCompiler(wasm);
}
