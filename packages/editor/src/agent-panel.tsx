"use client";

/**
 * The Agent tab (PRD F16, P7-4): chat with the design agent about the current page and
 * selection, with Skills (F17), a Deep toggle, live tool activity, Stop and Undo turn. The
 * agent's changes arrive through the project room like anyone's edits; while it works, the
 * layers it touches are highlighted on the canvas (`onTouching`).
 */
import type { ProjectDocument } from "@zerocanvas/model";
import type { AgentClientMessage, AgentServerMessage } from "@zerocanvas/protocol";
import { Button } from "@zerocanvas/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@zerocanvas/ui/components/popover";
import { cn } from "@zerocanvas/ui/lib/utils";
import {
  CheckIcon,
  Loader2Icon,
  RotateCcwIcon,
  SendIcon,
  SparklesIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { agentReducer, initialAgentState, toolLabel } from "./agent-state.ts";
import type { AgentHost, SkillOption } from "./host.ts";

export type AgentPanelProps = {
  host: AgentHost;
  doc: ProjectDocument;
  pageId: string;
  selection: string[];
  onTouching: (ids: string[]) => void;
};

export function AgentPanel({ host, doc, pageId, selection, onTouching }: AgentPanelProps) {
  const [state, dispatch] = useReducer(agentReducer, initialAgentState);
  const socket = useRef<WebSocket | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState("");
  const [skills, setSkills] = useState<SkillOption[]>([]);
  const [active, setActive] = useState<string[]>([]);
  const [deep, setDeep] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-runs it (Reconnect)
  useEffect(() => {
    let closed = false;
    dispatch({ type: "connecting" });
    void host
      .connect()
      .then((ws) => {
        if (closed) return ws.close();
        socket.current = ws;
        ws.addEventListener("message", (e) => {
          try {
            dispatch({ type: "message", msg: JSON.parse(String(e.data)) as AgentServerMessage });
          } catch {
            // Not ours; ignore.
          }
        });
        ws.addEventListener("close", () => {
          if (socket.current === ws) socket.current = null;
          dispatch({ type: "closed" });
        });
      })
      .catch(() => dispatch({ type: "closed" }));
    return () => {
      closed = true;
      socket.current?.close();
      socket.current = null;
    };
  }, [host, attempt]);

  useEffect(() => {
    void host.skills().then(setSkills, () => setSkills([]));
  }, [host]);

  useEffect(() => onTouching(state.touching), [state.touching, onTouching]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when items change
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [state.items]);

  const send = (msg: AgentClientMessage) => socket.current?.send(JSON.stringify(msg));
  const submit = () => {
    const t = text.trim();
    if (!t || state.busy || state.connection !== "ready") return;
    send({ t: "turn", text: t, pageId, selection, skills: active, deep });
    dispatch({ type: "send", text: t });
    setText("");
  };

  const chips = useMemo(
    () =>
      selection
        .map((id) => doc.nodes[id])
        .filter((n) => n !== undefined)
        .map((n) => {
          const words =
            n.type === "text"
              ? n.content
                  .map((c) => c.text)
                  .join("")
                  .trim()
              : "";
          const label = n.name || (words.length > 24 ? `${words.slice(0, 23)}…` : words) || n.type;
          return { id: n.id, label };
        }),
    [selection, doc],
  );
  const activeSkills = skills.filter((s) => active.includes(s.id));

  return (
    <section aria-label="Agent" className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="xs" aria-label="Choose skills">
              <SparklesIcon aria-hidden /> Skills{active.length ? ` (${active.length})` : ""}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-1">
            <p
              id="agent-skills-heading"
              className="px-2 py-1 text-xs font-medium text-muted-foreground"
            >
              Skills shape how the agent designs
            </p>
            <fieldset
              aria-labelledby="agent-skills-heading"
              className="grid max-h-80 gap-0.5 overflow-y-auto"
            >
              {skills.map((s) => (
                <label
                  key={s.id}
                  className="flex cursor-pointer gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={active.includes(s.id)}
                    onChange={(e) =>
                      setActive((a) =>
                        e.target.checked ? [...a, s.id] : a.filter((x) => x !== s.id),
                      )
                    }
                  />
                  <span className="grid gap-0.5">
                    <span className="font-medium">{s.name}</span>
                    <span className="text-xs text-muted-foreground">{s.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          </PopoverContent>
        </Popover>
        {activeSkills.map((s) => (
          <span
            key={s.id}
            className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-900"
          >
            {s.name}
            <button
              type="button"
              aria-label={`Turn off ${s.name}`}
              className="rounded-full p-0.5 hover:bg-violet-200"
              onClick={() => setActive((a) => a.filter((x) => x !== s.id))}
            >
              <XIcon className="size-3" aria-hidden />
            </button>
          </span>
        ))}
        <label
          className="ml-auto flex items-center gap-1 text-xs"
          title="Use a stronger model for this turn (slower)"
        >
          <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} /> Deep
        </label>
      </div>

      <div
        ref={list}
        className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3 text-sm"
        aria-live="polite"
      >
        {state.items.length === 0 ? (
          <p className="text-muted-foreground">
            Ask for a change, like “Add a pricing section with three plans” or “Make the hero work
            on mobile”. Select layers to point at them.
          </p>
        ) : null}
        {state.items.map((item, i) => {
          const key = `${i}-${item.kind}`;
          switch (item.kind) {
            case "user":
              return (
                <p
                  key={key}
                  className="ml-6 rounded-lg bg-primary px-3 py-2 text-primary-foreground"
                >
                  {item.text}
                </p>
              );
            case "assistant":
              return (
                <p key={key} data-testid="agent-reply" className="whitespace-pre-wrap">
                  {item.text}
                </p>
              );
            case "tool":
              return (
                <p
                  key={key}
                  data-testid="agent-tool"
                  className="flex items-start gap-1.5 text-xs text-muted-foreground"
                >
                  {item.status === "running" ? (
                    <Loader2Icon className="mt-px size-3.5 animate-spin" aria-label="Running" />
                  ) : item.status === "ok" ? (
                    <CheckIcon className="mt-px size-3.5 text-emerald-600" aria-label="Done" />
                  ) : (
                    <XIcon className="mt-px size-3.5 text-red-600" aria-label="Not done" />
                  )}
                  <span>
                    <span className="font-medium text-foreground">{toolLabel(item.name)}</span>
                    {item.summary ? ` · ${item.summary}` : ""}
                  </span>
                </p>
              );
            case "note":
              return (
                <p
                  key={key}
                  role={item.tone === "error" ? "alert" : undefined}
                  className={cn(
                    "rounded-md px-2 py-1.5 text-xs",
                    item.tone === "error" ? "bg-red-50 text-red-800" : "bg-muted",
                  )}
                >
                  {item.text}
                </p>
              );
            default:
              return null;
          }
        })}
      </div>

      <div className="grid gap-2 border-t p-3">
        {chips.length ? (
          <ul className="flex flex-wrap gap-1" aria-label="Selected layers the agent will see">
            {chips.slice(0, 3).map((c) => (
              <li key={c.id} className="rounded-md bg-sky-100 px-1.5 py-0.5 text-xs text-sky-900">
                {c.label}
              </li>
            ))}
            {chips.length > 3 ? (
              <li className="text-xs text-muted-foreground">+{chips.length - 3}</li>
            ) : null}
          </ul>
        ) : null}
        <textarea
          aria-label="Message the agent"
          className="min-h-16 w-full resize-none rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          placeholder={
            state.connection === "ready" ? "Describe a change…" : "Connecting to the agent…"
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="flex items-center gap-2">
          {state.busy ? (
            <Button size="sm" variant="destructive" onClick={() => send({ t: "stop" })}>
              <SquareIcon aria-hidden /> Stop
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={submit}
              disabled={!text.trim() || state.connection !== "ready"}
            >
              <SendIcon aria-hidden /> Send
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={!state.canUndo || state.busy}
            onClick={() => send({ t: "undo" })}
          >
            <RotateCcwIcon aria-hidden /> Undo turn
          </Button>
          <span className="ml-auto text-xs text-muted-foreground">
            {state.connection === "closed" ? (
              <button type="button" className="underline" onClick={() => setAttempt((n) => n + 1)}>
                Reconnect
              </button>
            ) : state.creditsLeft !== null ? (
              `${state.creditsLeft} credits left`
            ) : null}
          </span>
        </div>
      </div>
    </section>
  );
}
