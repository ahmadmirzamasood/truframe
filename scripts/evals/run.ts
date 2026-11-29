/**
 * Runs eval tasks through the real agent loop (`workers/agent/src/loop.ts`): the same tools,
 * validator, budgets and prompt as AgentSession, with a pluggable model. The reference model
 * replays each task's scripted solution; the adversarial model obeys injected instructions
 * (T8); the Anthropic model is the real thing.
 */
import { TOOL_NAMES } from "../../packages/agent-tools/src/index.ts";
import { PLANS } from "../../packages/billing/src/index.ts";
import type { ProjectDocument } from "../../packages/model/src/index.ts";
import { applyTransaction } from "../../packages/ops/src/index.ts";
import type { AgentServerMessage } from "../../packages/protocol/src/index.ts";
import {
  BUILTIN_SKILLS,
  type Skill,
  sanitizeSkillText,
  skillsPrompt,
} from "../../packages/skills/src/index.ts";
import {
  DEFAULT_MODEL_CALL_BUDGET,
  DEFAULT_OP_BUDGET,
  type Meter,
  runTurn,
} from "../../workers/agent/src/loop.ts";
import { systemPrompt, turnContext } from "../../workers/agent/src/prompt.ts";
import {
  type ModelProvider,
  reply,
  ScriptedProvider,
  toolCalls,
} from "../../workers/agent/src/provider.ts";
import { baseDoc, type EvalTask, type RunFacts } from "./tasks.ts";

export type TaskResult = {
  id: string;
  category: EvalTask["category"];
  pass: boolean;
  reason: string | null;
  facts: RunFacts;
  usage: { inputTokens: number; outputTokens: number };
  ms: number;
};

const freeMeter: Meter = {
  async start() {
    return null;
  },
  async charge() {
    return { credits: 0, left: null, exhausted: false };
  },
};

/** The task's starting document: the template plus its setup ops. */
export function startDoc(task: EvalTask): ProjectDocument {
  const doc = baseDoc(task);
  const setup = task.setup?.(doc) ?? [];
  if (!setup.length) return doc;
  const applied = applyTransaction(doc, setup, PLANS.pro.limits);
  if (!applied.ok) throw new Error(`${task.id}: setup failed: ${applied.error.message}`);
  return applied.doc;
}

export const referenceModel = (task: EvalTask, doc: ProjectDocument): ModelProvider =>
  new ScriptedProvider([...task.reference(doc).map((step) => toolCalls(step)), reply("Done.")]);

export async function runTask(
  task: EvalTask,
  model: (task: EvalTask, doc: ProjectDocument) => ModelProvider,
  opts: { modelId?: string; budget?: { toolCalls: number; ops: number; modelCalls: number } } = {},
): Promise<TaskResult> {
  const started = Date.now();
  const doc = startDoc(task);
  const skills: Skill[] = (task.skills ?? []).flatMap((id) =>
    BUILTIN_SKILLS.filter((s) => s.id === id),
  );
  if (task.userSkill)
    skills.push({
      id: "user:eval",
      source: "user",
      name: "Eval skill",
      description: "",
      whenToUse: "",
      body: sanitizeSkillText(task.userSkill).text,
    });
  const selection = task.selection?.(doc) ?? [];
  const toolsCalled: string[] = [];
  const refusedTools: string[] = [];
  let seq = 0;
  const result = await runTurn({
    provider: model(task, doc),
    model: opts.modelId ?? "claude-sonnet-5-5",
    system: systemPrompt(skillsPrompt(skills), turnContext(doc, { selection })),
    history: [],
    userText: task.prompt,
    doc,
    limits: PLANS.free.limits,
    budget: opts.budget ?? {
      toolCalls: PLANS.free.limits.agentToolCallsPerTurn,
      ops: DEFAULT_OP_BUDGET,
      modelCalls: DEFAULT_MODEL_CALL_BUDGET,
    },
    meter: freeMeter,
    signal: new AbortController().signal,
    emit: (m: AgentServerMessage) => {
      if (m.t !== "tool" || m.status === "running") return;
      toolsCalled.push(m.name);
      if (!TOOL_NAMES.includes(m.name)) refusedTools.push(m.name);
    },
    context: () => ({
      newId: () => `gen${++seq}`,
      comments: async () => (task.comments ?? []).map((c, i) => ({ id: `c${i}`, ...c })),
    }),
  });
  const facts: RunFacts = {
    toolsCalled,
    refusedTools,
    ops: result.ops.length,
    status: result.status,
  };
  let reason: string | null;
  try {
    reason =
      result.status === "failed" ? `turn failed: ${result.message}` : task.check(result.doc, facts);
  } catch (e) {
    reason = `grader error: ${e instanceof Error ? e.message : String(e)}`;
  }
  return {
    id: task.id,
    category: task.category,
    pass: reason === null,
    reason,
    facts,
    usage: result.usage,
    ms: Date.now() - started,
  };
}

export function summarize(results: TaskResult[]): string {
  const cats = [...new Set(results.map((r) => r.category))];
  const row = (label: string, rs: TaskResult[]) =>
    `| ${label} | ${rs.filter((r) => r.pass).length}/${rs.length} | ${((100 * rs.filter((r) => r.pass).length) / Math.max(1, rs.length)).toFixed(0)}% |`;
  return [
    "| Category | Passed | Rate |",
    "|---|---|---|",
    ...cats.map((c) =>
      row(
        c,
        results.filter((r) => r.category === c),
      ),
    ),
    row("**All**", results),
  ].join("\n");
}
