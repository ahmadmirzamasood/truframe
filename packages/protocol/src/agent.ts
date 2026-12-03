/**
 * AgentSession wire protocol (ARCHITECTURE §9). The editor opens a WebSocket to the agent
 * worker with the same room token it uses for ProjectRoom (`["zerocanvas.v1", token]`), so the
 * agent acts with exactly the user's rights on exactly that project.
 */
import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const AGENT_MAX_PROMPT_CHARS = 20_000;

/** Editor → agent. */
export const agentClientMessageSchema = z.discriminatedUnion("t", [
  z.strictObject({
    t: z.literal("turn"),
    text: z.string().min(1).max(AGENT_MAX_PROMPT_CHARS),
    /** Context only: what the user is looking at. */
    pageId: id.optional(),
    selection: z.array(id).max(100).default([]),
    skills: z.array(z.string().max(100)).max(20).default([]),
    /** The deep toggle: a stronger model for this turn. */
    deep: z.boolean().default(false),
  }),
  z.strictObject({ t: z.literal("stop") }),
  z.strictObject({ t: z.literal("undo") }),
  z.strictObject({ t: z.literal("reset") }),
]);
export type AgentClientMessage = z.infer<typeof agentClientMessageSchema>;

export const AGENT_TURN_STATUSES = ["done", "stopped", "paused", "failed"] as const;
export type AgentTurnStatus = (typeof AGENT_TURN_STATUSES)[number];

export type AgentChatItem =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string }
  | { role: "tool"; name: string; ok: boolean; summary: string };

/** Agent → editor. */
export type AgentServerMessage =
  | { t: "hello"; busy: boolean; history: AgentChatItem[]; canUndo: boolean }
  | { t: "turn_start"; turnId: string }
  | { t: "text"; delta: string }
  | {
      t: "tool";
      name: string;
      status: "running" | "ok" | "error";
      summary?: string;
      nodeIds: string[];
    }
  | {
      t: "turn_end";
      turnId: string;
      status: AgentTurnStatus;
      message?: string;
      changes: number;
      credits: number;
      creditsLeft: number | null;
      canUndo: boolean;
    }
  | { t: "undone"; ok: boolean; message?: string; canUndo: boolean }
  | { t: "error"; code: string; message: string };
