/** Verify tools (ARCHITECTURE §9): look at the result. Screenshots cost extra (BILLING §3). */
import {
  BREAKPOINT_IDS,
  idSchema,
  type Node,
  type ProjectDocument,
  validateDocument,
} from "@zerocanvas/model";
import { z } from "zod";
import { nodeOrFail, pageOfNode, pageOrFail, plainText, subtreeIds } from "./doc.ts";
import { defineTool, ToolError } from "./tool.ts";

export const screenshotTool = defineTool({
  name: "screenshot",
  description:
    "A PNG of a page at a breakpoint, or of one layer (cropped). Costs more than other tools; " +
    "use it to check visual results, not to read structure.",
  kind: "verify",
  input: z.strictObject({
    pageId: idSchema.optional().describe("Default: the layer's page, else the first page"),
    breakpoint: z.enum(BREAKPOINT_IDS).optional().describe("Default desktop"),
    nodeId: idSchema.optional(),
  }),
  async run(ctx, input) {
    if (!ctx.screenshot) throw new ToolError("Screenshots aren't available here.");
    const page = input.nodeId
      ? (pageOfNode(ctx.doc, nodeOrFail(ctx.doc, input.nodeId).id) ??
        pageOrFail(ctx.doc, input.pageId))
      : pageOrFail(ctx.doc, input.pageId);
    const breakpoint = input.breakpoint ?? "desktop";
    if (!ctx.doc.breakpoints[breakpoint])
      throw new ToolError(`This project has no ${breakpoint} breakpoint.`);
    const image = await ctx.screenshot({ pageId: page.id, breakpoint, nodeId: input.nodeId });
    return {
      image,
      nodeIds: input.nodeId ? [input.nodeId] : [],
      text: `Screenshot of ${input.nodeId ?? page.path} at ${breakpoint} (${image.width}x${image.height}).`,
    };
  },
});

/** Problems a model can fix by editing the design: invalid references and basic accessibility. */
export function designDiagnostics(doc: ProjectDocument): string[] {
  const result = validateDocument(doc);
  if (!result.ok)
    return result.issues.slice(0, 50).map((i) => `error ${i.path.join(".")}: ${i.message}`);
  const d = result.doc;
  const out: string[] = [];
  for (const page of d.pages) {
    const ids = subtreeIds(d, page.root);
    const nodes = ids.map((id) => d.nodes[id] as Node);
    const h1 = nodes.filter((n) => n.type === "text" && n.tag === "h1").length;
    if (h1 === 0) out.push(`warning page ${page.id} (${page.path}): no h1 heading`);
    if (h1 > 1) out.push(`warning page ${page.id} (${page.path}): ${h1} h1 headings; use one`);
    if (!page.seo.description)
      out.push(`warning page ${page.id} (${page.path}): empty SEO description`);
    for (const n of nodes) {
      if (n.type === "image" && !n.decorative && !n.alt.trim())
        out.push(
          `warning ${n.id}: image without alt text (set alt, or decorative if it adds nothing)`,
        );
      if (n.type === "link") {
        const text = subtreeIds(d, n.id)
          .map((id) => plainText(d.nodes[id] as Node))
          .join("")
          .trim();
        if (!text && !n.ariaLabel) out.push(`warning ${n.id}: link without text or ariaLabel`);
      }
    }
  }
  return out;
}

export const getCompileDiagnosticsTool = defineTool({
  name: "get_compile_diagnostics",
  description:
    "Check the design compiles, and list problems: invalid references, missing alt text, " +
    "links without text, pages without one h1 or an SEO description.",
  kind: "verify",
  input: z.strictObject({}),
  async run(ctx) {
    const issues = designDiagnostics(ctx.doc);
    let compiled = "not checked here";
    if (ctx.files) {
      try {
        compiled = `ok (${Object.keys(await ctx.files()).length} files)`;
      } catch (e) {
        compiled = `failed: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    return {
      text: [`compile: ${compiled}`, ...(issues.length ? issues : ["no problems found"])].join(
        "\n",
      ),
    };
  },
});

export const VERIFY_TOOLS = [screenshotTool, getCompileDiagnosticsTool];
