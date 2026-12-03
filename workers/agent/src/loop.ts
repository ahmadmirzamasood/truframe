/**
 * One agent turn (ARCHITECTURE §9): the model loop from a user message to the model's final
 * answer. Pure apart from its dependencies, so tests drive it with a scripted model.
 *
 * - Every tool's ops are applied to a working copy of the document with the same validator
 *   ProjectRoom uses, so later tools see earlier changes and a bad op is reported to the model
 *   without touching the project. The session commits the turn's ops as one transaction.
 * - Only registered tools run; anything else the model asks for is refused (SECURITY T8).
 * - Budgets per turn (tool calls, ops, model calls) end the turn as `paused`; the user
 *   confirms by asking it to continue.
 * - Credits are checked before the first call and charged after every call (BILLING §3).
 */
import type Anthropic from "@anthropic-ai/sdk";
import {
  type AgentTool,
  TOOLS,
  type ToolContext,
  toolJsonSchema,
  untrusted,
} from "@zerocanvas/agent-tools";
import type { ProjectDocument } from "@zerocanvas/model";
import { applyTransaction, type Op, type OpLimits } from "@zerocanvas/ops";
import type { AgentServerMessage, AgentTurnStatus } from "@zerocanvas/protocol";
import type { ContentBlock, Message, ModelProvider, ToolSpec } from "./provider.ts";

export type TurnBudget = {
  /** Tool calls in one turn (plan `agentToolCallsPerTurn`). */
  toolCalls: number;
  /**
   * Changes in one turn's transaction (SECURITY: per-turn budget): each op counts 1, except that
   * ops carrying layers count one per layer, so one big `insert_nodes` can't slip past.
   */
  ops: number;
  /** Model calls in one turn. */
  modelCalls: number;
};

export const DEFAULT_OP_BUDGET = 2_000;

/** How much an op counts against the turn's change budget. */
export function opWeight(op: Op): number {
  return op.op === "insertNodes" || op.op === "addPage" || op.op === "addComponent"
    ? op.nodes.length
    : 1;
}
const weigh = (ops: readonly Op[]) => ops.reduce((n, op) => n + opWeight(op), 0);
export const DEFAULT_MODEL_CALL_BUDGET = 40;

export type Usage = { inputTokens: number; outputTokens: number };

export interface Meter {
  /** Before the first model call; a message when the turn may not start. */
  start(): Promise<string | null>;
  /** After every model call with the turn's running total. */
  charge(total: Usage): Promise<{ credits: number; left: number | null; exhausted: boolean }>;
}

export type TurnInput = {
  provider: ModelProvider;
  model: string;
  system: [stable: string, turn: string];
  history: Message[];
  userText: string;
  doc: ProjectDocument;
  limits: OpLimits;
  budget: TurnBudget;
  meter: Meter;
  signal: AbortSignal;
  emit: (msg: AgentServerMessage) => void;
  /** Callbacks for the tools (code, screenshots), built for the working document of the moment. */
  context?: (doc: ProjectDocument) => Omit<Partial<ToolContext>, "doc">;
  tools?: readonly AgentTool[];
};

export type TurnResult = {
  status: AgentTurnStatus;
  message?: string;
  ops: Op[];
  doc: ProjectDocument;
  history: Message[];
  usage: Usage;
  credits: number;
  creditsLeft: number | null;
  toolCalls: number;
};

export function toolSpecs(tools: readonly AgentTool[]): ToolSpec[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: toolJsonSchema(t) as ToolSpec["input_schema"],
    // The SDK streams tool input as generated; every input is re-validated by its zod schema.
    eager_input_streaming: true,
  }));
}

type ToolUse = Extract<ContentBlock, { type: "tool_use" }>;

export async function runTurn(input: TurnInput): Promise<TurnResult> {
  const tools = input.tools ?? TOOLS;
  const specs = toolSpecs(tools);
  const history: Message[] = [...input.history, { role: "user", content: input.userText }];
  let doc = input.doc;
  const ops: Op[] = [];
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  let toolCalls = 0;
  let credits = 0;
  let creditsLeft: number | null = null;
  const end = (status: AgentTurnStatus, message?: string): TurnResult => ({
    status,
    message,
    ops,
    doc,
    history,
    usage,
    credits,
    creditsLeft,
    toolCalls,
  });

  const refused = await input.meter.start();
  if (refused) return end("failed", refused);

  for (let call = 0; ; call++) {
    if (input.signal.aborted) return end("stopped");
    if (call >= input.budget.modelCalls)
      return end("paused", "This turn reached its step limit. Ask me to continue.");
    let res: Awaited<ReturnType<ModelProvider["call"]>>;
    try {
      res = await input.provider.call(
        { model: input.model, system: input.system, tools: specs, messages: history },
        { signal: input.signal, onText: (delta) => input.emit({ t: "text", delta }) },
      );
    } catch (e) {
      if (input.signal.aborted) return end("stopped");
      throw e;
    }
    usage.inputTokens += res.usage.inputTokens;
    usage.outputTokens += res.usage.outputTokens;
    const charged = await input.meter.charge(usage);
    credits = charged.credits;
    creditsLeft = charged.left;
    history.push({ role: "assistant", content: res.content });

    const uses = res.content.filter((b): b is ToolUse => b.type === "tool_use");
    if (res.stopReason === "refusal") return end("failed", "The model declined this request.");
    if (res.stopReason === "max_tokens" && uses.length)
      return end("failed", "The reply was cut off. Try a smaller request.");
    if (res.stopReason !== "tool_use" || !uses.length) return end("done");

    const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
    let paused: string | null = null;
    for (const use of uses) {
      if (paused || input.signal.aborted) {
        results.push({
          type: "tool_result",
          tool_use_id: use.id,
          is_error: true,
          content: "Not run: the turn ended.",
        });
        continue;
      }
      if (toolCalls >= input.budget.toolCalls) {
        paused = `This turn used its ${input.budget.toolCalls} tool calls. Ask me to continue.`;
        results.push({ type: "tool_result", tool_use_id: use.id, is_error: true, content: paused });
        continue;
      }
      toolCalls++;
      const tool = tools.find((t) => t.name === use.name);
      if (!tool) {
        input.emit({
          t: "tool",
          name: use.name,
          status: "error",
          summary: "Not an available tool",
          nodeIds: [],
        });
        results.push({
          type: "tool_result",
          tool_use_id: use.id,
          is_error: true,
          content: `There is no tool named "${use.name}". Only the listed ZeroCanvas tools exist.`,
        });
        continue;
      }
      input.emit({ t: "tool", name: tool.name, status: "running", nodeIds: [] });
      const out = await tool.run({ ...input.context?.(doc), doc }, use.input);
      let text = out.text;
      let isError = out.isError === true;
      if (!isError && out.ops?.length) {
        if (weigh(ops) + weigh(out.ops) > input.budget.ops) {
          isError = true;
          text = `Not applied: this turn may change at most ${input.budget.ops} things.`;
          paused = "This turn reached its change limit. Ask me to continue.";
        } else {
          const applied = applyTransaction(doc, out.ops, input.limits);
          if (applied.ok) {
            doc = applied.doc;
            ops.push(...applied.ops);
          } else {
            isError = true;
            text = `Not applied: ${applied.error.message}`;
          }
        }
      }
      input.emit({
        t: "tool",
        name: tool.name,
        status: isError ? "error" : "ok",
        summary: isError ? text.slice(0, 200) : text.split("\n")[0]?.slice(0, 200),
        nodeIds: out.nodeIds ?? [],
      });
      const content = tool.kind === "write" || isError ? text : untrusted(text);
      results.push({
        type: "tool_result",
        tool_use_id: use.id,
        is_error: isError,
        content: out.image
          ? [
              {
                type: "image",
                source: { type: "base64", media_type: out.image.mediaType, data: out.image.data },
              },
              { type: "text", text: content },
            ]
          : content,
      });
    }
    history.push({ role: "user", content: results });
    if (charged.exhausted) return end("paused", "You're out of agent credits for this month.");
    if (paused) return end("paused", paused);
  }
}
