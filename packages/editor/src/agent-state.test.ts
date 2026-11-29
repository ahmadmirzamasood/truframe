import { describe, expect, it } from "vitest";
import { agentReducer, initialAgentState, toolLabel } from "./agent-state.ts";

const run = (...actions: Parameters<typeof agentReducer>[1][]) =>
  actions.reduce(agentReducer, initialAgentState);
const m = (msg: Parameters<typeof agentReducer>[1] extends infer A ? A : never) => msg;

describe("agent tab state", () => {
  it("streams text into one reply, shows tools and highlights the layers they touch", () => {
    const s = run(
      { type: "message", msg: { t: "hello", busy: false, history: [], canUndo: false } },
      { type: "send", text: "Add a hero" },
      { type: "message", msg: { t: "turn_start", turnId: "t1" } },
      { type: "message", msg: { t: "text", delta: "Adding " } },
      { type: "message", msg: { t: "text", delta: "a hero." } },
      { type: "message", msg: { t: "tool", name: "insert_nodes", status: "running", nodeIds: [] } },
      {
        type: "message",
        msg: {
          t: "tool",
          name: "insert_nodes",
          status: "ok",
          summary: "Inserted 3",
          nodeIds: ["a", "b"],
        },
      },
    );
    expect(s.busy).toBe(true);
    expect(s.touching).toEqual(["a", "b"]);
    expect(s.items).toEqual([
      { kind: "user", text: "Add a hero" },
      { kind: "assistant", text: "Adding a hero.", streaming: false },
      { kind: "tool", name: "insert_nodes", status: "ok", summary: "Inserted 3" },
    ]);
    const done = agentReducer(s, {
      type: "message",
      msg: {
        t: "turn_end",
        turnId: "t1",
        status: "done",
        changes: 1,
        credits: 1,
        creditsLeft: 29,
        canUndo: true,
      },
    });
    expect(done).toMatchObject({ busy: false, canUndo: true, creditsLeft: 29, touching: [] });
  });

  it("explains stopped, paused and failed turns, and undo results", () => {
    const stopped = run(
      { type: "send", text: "x" },
      {
        type: "message",
        msg: {
          t: "turn_end",
          turnId: "t",
          status: "stopped",
          changes: 0,
          credits: 1,
          creditsLeft: 1,
          canUndo: false,
        },
      },
    );
    expect(stopped.items.at(-1)).toMatchObject({
      kind: "note",
      text: expect.stringContaining("Stopped"),
    });
    const failed = agentReducer(
      stopped,
      m({
        type: "message",
        msg: {
          t: "turn_end",
          turnId: "t",
          status: "failed",
          message: "Out of credits.",
          changes: 0,
          credits: 0,
          creditsLeft: 0,
          canUndo: false,
        },
      }),
    );
    expect(failed.items.at(-1)).toEqual({ kind: "note", tone: "error", text: "Out of credits." });
    const undone = agentReducer(failed, {
      type: "message",
      msg: { t: "undone", ok: true, canUndo: false },
    });
    expect(undone.items.at(-1)).toMatchObject({ text: "Undid the agent's last turn." });
  });

  it("restores the conversation on reconnect", () => {
    const s = run({
      type: "message",
      msg: {
        t: "hello",
        busy: false,
        canUndo: true,
        history: [
          { role: "user", text: "hi" },
          { role: "tool", name: "find_nodes", ok: true, summary: "2 layers" },
          { role: "assistant", text: "Hello" },
        ],
      },
    });
    expect(s.items.map((i) => i.kind)).toEqual(["user", "tool", "assistant"]);
    expect(s.canUndo).toBe(true);
  });

  it("labels tools in plain words", () => {
    expect(toolLabel("insert_nodes")).toBe("Added layers");
    expect(toolLabel("publish_site")).toBe("Tried “publish_site”");
  });
});
