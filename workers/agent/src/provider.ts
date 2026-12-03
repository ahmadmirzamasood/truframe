/**
 * The model behind the agent. `AnthropicProvider` streams from the Messages API with the
 * Anthropic TypeScript SDK; `ScriptedProvider` replays canned responses (tests, evals and
 * `ZEROCANVAS_AGENT_MOCK=1` local dev), so nothing in CI ever calls a real model.
 */
import Anthropic from "@anthropic-ai/sdk";

export type Message = Anthropic.Beta.Messages.BetaMessageParam;
export type ContentBlock = Anthropic.Beta.Messages.BetaContentBlock;
export type ToolSpec = Anthropic.Beta.Messages.BetaTool;

export const DEFAULT_MODEL = "claude-sonnet-5-5";
export const DEEP_MODEL = "claude-opus-5-5";
export const MAX_OUTPUT_TOKENS = 16_000;

export type ModelRequest = {
  model: string;
  /** Stable part first (cached across turns), then this turn's context. */
  system: [stable: string, turn: string];
  tools: ToolSpec[];
  messages: Message[];
};

export type ModelResponse = {
  content: ContentBlock[];
  stopReason: string | null;
  usage: { inputTokens: number; outputTokens: number };
};

export interface ModelProvider {
  /** True when turns on this provider are paid by the user's own key (no credits). */
  readonly ownKey: boolean;
  call(
    req: ModelRequest,
    opts: { signal: AbortSignal; onText: (delta: string) => void },
  ): Promise<ModelResponse>;
}

export class AnthropicProvider implements ModelProvider {
  private readonly client: Anthropic;
  // Plain fields, not parameter properties: scripts run this file with Node's type stripping.
  readonly ownKey: boolean;
  constructor(apiKey: string, ownKey: boolean) {
    this.ownKey = ownKey;
    // maxRetries covers 429/5xx; the turn's own budget bounds the total.
    this.client = new Anthropic({ apiKey, maxRetries: 2 });
  }

  async call(req: ModelRequest, opts: { signal: AbortSignal; onText: (delta: string) => void }) {
    const stream = this.client.beta.messages.stream(
      {
        model: req.model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: [
          { type: "text", text: req.system[0], cache_control: { type: "ephemeral" } },
          { type: "text", text: req.system[1] },
        ],
        tools: req.tools,
        messages: req.messages,
        // A refusal on the primary model is retried server-side on a suitable fallback.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      },
      { signal: opts.signal },
    );
    stream.on("text", (delta) => opts.onText(delta));
    const message = await stream.finalMessage();
    return {
      content: message.content,
      stopReason: message.stop_reason,
      usage: {
        inputTokens:
          message.usage.input_tokens +
          (message.usage.cache_read_input_tokens ?? 0) +
          (message.usage.cache_creation_input_tokens ?? 0),
        outputTokens: message.usage.output_tokens,
      },
    };
  }
}

/** One scripted step: a response, or a function of the request (to read tool results). */
export type ScriptStep = ModelResponse | ((req: ModelRequest) => ModelResponse);

export class ScriptedProvider implements ModelProvider {
  readonly calls: ModelRequest[] = [];
  private index = 0;
  private readonly steps: ScriptStep[];
  readonly ownKey: boolean;
  constructor(steps: ScriptStep[], ownKey = false) {
    this.steps = steps;
    this.ownKey = ownKey;
  }

  async call(req: ModelRequest, opts: { signal: AbortSignal; onText: (delta: string) => void }) {
    if (opts.signal.aborted) throw new DOMException("Aborted", "AbortError");
    this.calls.push(structuredClone(req));
    const step = this.steps[this.index++];
    if (!step) return reply("Done.");
    const res = typeof step === "function" ? step(req) : step;
    for (const b of res.content) if (b.type === "text") opts.onText(b.text);
    return res;
  }
}

let toolSeq = 0;

/** A scripted assistant reply that calls tools. */
export function toolCalls(
  calls: { name: string; input: unknown }[],
  usage = { inputTokens: 3_000, outputTokens: 300 },
  text = "",
): ModelResponse {
  return {
    content: [
      ...(text ? [{ type: "text", text, citations: null } as ContentBlock] : []),
      ...calls.map(
        (c) =>
          ({
            type: "tool_use",
            id: `toolu_${++toolSeq}`,
            name: c.name,
            input: c.input,
          }) as ContentBlock,
      ),
    ],
    stopReason: "tool_use",
    usage,
  };
}

export function reply(
  text: string,
  usage = { inputTokens: 3_000, outputTokens: 200 },
): ModelResponse {
  return {
    content: [{ type: "text", text, citations: null } as ContentBlock],
    stopReason: "end_turn",
    usage,
  };
}
