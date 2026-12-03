/**
 * The Agent tab's state (P7-4), as a pure reducer over AgentSession messages
 * (`packages/protocol/src/agent.ts`), so the UI rules are unit-tested without a socket.
 */
import type { AgentChatItem, AgentServerMessage, AgentTurnStatus } from "@zerocanvas/protocol";

export type AgentItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string; streaming: boolean }
  | { kind: "tool"; name: string; status: "running" | "ok" | "error"; summary: string }
  | { kind: "note"; tone: "info" | "error"; text: string };

export type AgentState = {
  connection: "connecting" | "ready" | "closed";
  busy: boolean;
  items: AgentItem[];
  canUndo: boolean;
  creditsLeft: number | null;
  /** Layers the agent is touching in the current turn (canvas highlight). */
  touching: string[];
};

export const initialAgentState: AgentState = {
  connection: "connecting",
  busy: false,
  items: [],
  canUndo: false,
  creditsLeft: null,
  touching: [],
};

const TOOL_LABELS: Record<string, string> = {
  get_project: "Read the project",
  list_pages: "Listed pages",
  get_page_tree: "Read the page",
  get_node: "Read a layer",
  find_nodes: "Searched layers",
  get_variables: "Read variables",
  get_components: "Read components",
  list_assets: "Listed assets",
  read_code_file: "Read code",
  get_comments: "Read comments",
  insert_nodes: "Added layers",
  update_node: "Changed a layer",
  move_node: "Moved a layer",
  delete_nodes: "Deleted layers",
  bind_variable: "Bound a variable",
  set_animation: "Set an animation",
  upsert_variables: "Updated variables",
  create_component: "Made a component",
  set_instance_overrides: "Changed an instance",
  add_page: "Added a page",
  update_page: "Changed a page",
  screenshot: "Took a screenshot",
  get_compile_diagnostics: "Checked the design",
};

export function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? `Tried “${name}”`;
}

const END_NOTES: Record<Exclude<AgentTurnStatus, "done">, string> = {
  stopped: "Stopped. Changes made before you stopped were kept; Undo turn reverts them.",
  paused: "Paused.",
  failed: "The turn failed.",
};

function fromHistory(items: AgentChatItem[]): AgentItem[] {
  return items.map((i) =>
    i.role === "user"
      ? { kind: "user", text: i.text }
      : i.role === "assistant"
        ? { kind: "assistant", text: i.text, streaming: false }
        : { kind: "tool", name: i.name, status: i.ok ? "ok" : "error", summary: i.summary },
  );
}

export type AgentAction =
  | { type: "message"; msg: AgentServerMessage }
  | { type: "send"; text: string }
  | { type: "closed" }
  | { type: "connecting" };

export function agentReducer(state: AgentState, action: AgentAction): AgentState {
  switch (action.type) {
    case "connecting":
      return { ...state, connection: "connecting" };
    case "closed":
      return { ...state, connection: "closed", busy: false, touching: [] };
    case "send":
      return { ...state, busy: true, items: [...state.items, { kind: "user", text: action.text }] };
    case "message":
      return onMessage(state, action.msg);
  }
}

function onMessage(state: AgentState, msg: AgentServerMessage): AgentState {
  switch (msg.t) {
    case "hello":
      return {
        ...state,
        connection: "ready",
        busy: msg.busy,
        canUndo: msg.canUndo,
        items: fromHistory(msg.history),
        touching: [],
      };
    case "turn_start":
      return { ...state, busy: true, touching: [] };
    case "text": {
      const last = state.items.at(-1);
      if (last?.kind === "assistant" && last.streaming) {
        return {
          ...state,
          items: [...state.items.slice(0, -1), { ...last, text: last.text + msg.delta }],
        };
      }
      return {
        ...state,
        items: [...state.items, { kind: "assistant", text: msg.delta, streaming: true }],
      };
    }
    case "tool": {
      const items = state.items.map((i) =>
        i.kind === "assistant" ? { ...i, streaming: false } : i,
      );
      const last = items.at(-1);
      const entry: AgentItem = {
        kind: "tool",
        name: msg.name,
        status: msg.status,
        summary: msg.summary ?? "",
      };
      const replaced =
        last?.kind === "tool" &&
        last.name === msg.name &&
        last.status === "running" &&
        msg.status !== "running";
      return {
        ...state,
        items: replaced ? [...items.slice(0, -1), entry] : [...items, entry],
        touching: msg.nodeIds.length
          ? [...new Set([...state.touching, ...msg.nodeIds])].slice(-50)
          : state.touching,
      };
    }
    case "turn_end": {
      const items: AgentItem[] = state.items.map((i) =>
        i.kind === "assistant" ? { ...i, streaming: false } : i,
      );
      if (msg.status !== "done")
        items.push({
          kind: "note",
          tone: msg.status === "failed" ? "error" : "info",
          text: msg.message ?? END_NOTES[msg.status],
        });
      return {
        ...state,
        busy: false,
        items,
        canUndo: msg.canUndo,
        creditsLeft: msg.creditsLeft,
        touching: [],
      };
    }
    case "undone":
      return {
        ...state,
        canUndo: msg.canUndo,
        items: [
          ...state.items,
          msg.ok
            ? { kind: "note", tone: "info", text: "Undid the agent's last turn." }
            : { kind: "note", tone: "error", text: msg.message ?? "That turn couldn't be undone." },
        ],
      };
    case "error":
      return {
        ...state,
        busy: false,
        items: [...state.items, { kind: "note", tone: "error", text: msg.message }],
      };
  }
}
