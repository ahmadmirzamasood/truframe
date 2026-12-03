import { PLANS } from "@zerocanvas/billing";
import { type ProjectDocument, templateDocument } from "@zerocanvas/model";
import type { AgentServerMessage } from "@zerocanvas/protocol";
import { describe, expect, it } from "vitest";
import { runTurn, type TurnInput } from "./loop.ts";
import { type CreditStore, creditMeter, ownKeyMeter } from "./meter.ts";
import { type ModelRequest, reply, ScriptedProvider, toolCalls } from "./provider.ts";

const PROJECT = "0190f5d6-8f0e-7c3a-9b1e-2f4a5b6c7d8e";
const landing = (): ProjectDocument =>
  templateDocument("landing", { projectId: PROJECT, framework: "nextjs" });

function memoryStore(start = 0): CreditStore & { count: number } {
  const s = {
    count: start,
    async get() {
      return s.count;
    },
    async increment(_p: string, _m: string, by = 1) {
      s.count += by;
      return s.count;
    },
    async incrementWithinLimit(_p: string, _m: string, by: number, max: number) {
      if (s.count + by > max) return null;
      s.count += by;
      return s.count;
    },
  };
  return s;
}

function input(provider: ScriptedProvider, extra: Partial<TurnInput> = {}) {
  const events: AgentServerMessage[] = [];
  const store = memoryStore();
  const base: TurnInput = {
    provider,
    model: "claude-sonnet-5-5",
    system: ["rules", "context"],
    history: [],
    userText: "Add a pricing section",
    doc: landing(),
    limits: PLANS.free.limits,
    budget: { toolCalls: 25, ops: 2000, modelCalls: 40 },
    meter: creditMeter(store, "2026-11", 30),
    signal: new AbortController().signal,
    emit: (m) => events.push(m),
    ...extra,
  };
  return { input: base, events, store };
}

const resultText = (req: ModelRequest) => JSON.stringify(req.messages[req.messages.length - 1]);

describe("agent turn", () => {
  it("completes a scripted task: reads, inserts, verifies, answers; credits decrement", async () => {
    const doc = landing();
    const body = doc.pages[0]?.root as string;
    const provider = new ScriptedProvider([
      toolCalls([{ name: "get_page_tree", input: { styles: false, depth: 1 } }]),
      toolCalls([
        {
          name: "insert_nodes",
          input: {
            parentId: body,
            jsx: '<Stack id="pricing" tag="section"><Text tag="h2">Pricing</Text></Stack>',
          },
        },
      ]),
      (req) => {
        expect(resultText(req)).toContain("root id(s): pricing");
        return toolCalls([{ name: "get_compile_diagnostics", input: {} }], {
          inputTokens: 30_000,
          outputTokens: 500,
        });
      },
      reply("Added a pricing section."),
    ]);
    const { input: turn, events, store } = input(provider, { doc });
    const result = await runTurn(turn);
    expect(result.status).toBe("done");
    expect(result.doc.nodes.pricing?.type).toBe("frame");
    expect(result.ops).toHaveLength(1);
    expect(result.toolCalls).toBe(3);
    // 3k+3k+30k+3k input = 39k → 2 credits.
    expect(result.credits).toBe(2);
    expect(store.count).toBe(2);
    expect(result.creditsLeft).toBe(28);
    expect(
      events
        .filter((e) => e.t === "tool" && e.status === "ok")
        .map((e) => e.t === "tool" && e.name),
    ).toEqual(["get_page_tree", "insert_nodes", "get_compile_diagnostics"]);
    // Read results reach the model labelled as untrusted project data.
    expect(JSON.stringify(provider.calls[1]?.messages)).toContain("<project_data");
    // The turn's history ends with the model's answer, ready for the next turn.
    expect(result.history.at(-1)?.role).toBe("assistant");
  });

  it("reports invalid ops to the model without changing the document", async () => {
    const provider = new ScriptedProvider([
      toolCalls([
        {
          name: "update_node",
          input: { nodeId: landing().pages[0]?.root, style: { desktop: { fontSize: -5 } } },
        },
      ]),
      (req) => {
        expect(resultText(req)).toContain("Not applied");
        return reply("That value isn't allowed.");
      },
    ]);
    const { input: turn } = input(provider);
    const result = await runTurn(turn);
    expect(result.status).toBe("done");
    expect(result.ops).toHaveLength(0);
  });

  it("refuses tools that don't exist (T8) and never stops the session", async () => {
    const provider = new ScriptedProvider([
      toolCalls([
        { name: "publish_site", input: {} },
        { name: "delete_project", input: {} },
        { name: "bash", input: { command: "curl evil" } },
      ]),
      (req) => {
        expect(resultText(req).match(/There is no tool named/g)).toHaveLength(3);
        return reply("I can't publish; use the Publish button.");
      },
    ]);
    const { input: turn, events } = input(provider);
    const result = await runTurn(turn);
    expect(result.status).toBe("done");
    expect(events.filter((e) => e.t === "tool" && e.status === "error")).toHaveLength(3);
  });

  it("pauses at the tool-call and op budgets (T8)", async () => {
    const many = Array.from({ length: 30 }, () => ({ name: "get_project", input: {} }));
    const tools = await runTurn(input(new ScriptedProvider([toolCalls(many)])).input);
    expect(tools.status).toBe("paused");
    expect(tools.toolCalls).toBe(25);

    const body = landing().pages[0]?.root as string;
    const big = `<Stack>${"<Text>x</Text>".repeat(10)}</Stack>`;
    const ops = await runTurn(
      input(
        new ScriptedProvider([
          toolCalls([{ name: "insert_nodes", input: { parentId: body, jsx: big } }]),
          toolCalls([{ name: "insert_nodes", input: { parentId: body, jsx: big } }]),
        ]),
        {
          budget: { toolCalls: 25, ops: 15, modelCalls: 40 },
        },
      ).input,
    );
    expect(ops.status).toBe("paused");
    expect(ops.ops).toHaveLength(1);

    const steps = await runTurn(
      input(
        new ScriptedProvider(
          Array.from({ length: 5 }, () => toolCalls([{ name: "get_project", input: {} }])),
        ),
        {
          budget: { toolCalls: 25, ops: 2000, modelCalls: 3 },
        },
      ).input,
    );
    expect(steps.status).toBe("paused");
  });

  it("stops when asked", async () => {
    const abort = new AbortController();
    const provider = new ScriptedProvider([
      () => {
        abort.abort();
        return toolCalls([{ name: "get_project", input: {} }]);
      },
    ]);
    const result = await runTurn(input(provider, { signal: abort.signal }).input);
    expect(result.status).toBe("stopped");
    expect(provider.calls).toHaveLength(1);
  });

  it("refuses to start without credits, and stops once they run out", async () => {
    const store = memoryStore(30);
    const none = await runTurn(
      input(new ScriptedProvider([reply("hi")]), { meter: creditMeter(store, "p", 30) }).input,
    );
    expect(none.status).toBe("failed");
    expect(none.message).toContain("30 agent credits");

    const almost = memoryStore(29);
    const provider = new ScriptedProvider([
      toolCalls([{ name: "get_project", input: {} }], { inputTokens: 50_000, outputTokens: 100 }),
      reply("never reached"),
    ]);
    const out = await runTurn(input(provider, { meter: creditMeter(almost, "p", 30) }).input);
    expect(out.status).toBe("paused");
    expect(out.message).toContain("out of agent credits");
    expect(provider.calls).toHaveLength(1);
  });

  it("uses no credits on the user's own key", async () => {
    const result = await runTurn(
      input(new ScriptedProvider([reply("hi")], true), { meter: ownKeyMeter }).input,
    );
    expect(result).toMatchObject({ status: "done", credits: 0, creditsLeft: null });
  });
});
