// Agent evals (P7-7): `pnpm eval` runs every task in scripts/evals/tasks.ts through the real agent
// loop and prints a pass table.
//
//   node scripts/eval.ts --reference        # the scripted reference solutions (no model, no key)
//   node scripts/eval.ts [--deep] [--only id,id] [--out dir]
//                                           # the real model; needs ANTHROPIC_API_KEY in your shell
//
// The real run calls the Anthropic API and costs money; it never runs in CI.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { AnthropicProvider, DEEP_MODEL, DEFAULT_MODEL } from "../workers/agent/src/provider.ts";
import { referenceModel, runTask, summarize, type TaskResult } from "./evals/run.ts";
import { TASKS } from "./evals/tasks.ts";

const { values } = parseArgs({
  options: {
    reference: { type: "boolean", default: false },
    deep: { type: "boolean", default: false },
    only: { type: "string" },
    out: { type: "string" },
  },
});

const key = process.env.ANTHROPIC_API_KEY;
if (!values.reference && !key) {
  console.error("Set ANTHROPIC_API_KEY in your shell for a real run, or pass --reference.");
  process.exit(2);
}
const only = values.only?.split(",");
const tasks = TASKS.filter((t) => !only || only.includes(t.id));
const modelId = values.deep ? DEEP_MODEL : DEFAULT_MODEL;
const results: TaskResult[] = [];
for (const task of tasks) {
  const r = await runTask(
    task,
    values.reference ? referenceModel : () => new AnthropicProvider(key as string, true),
    {
      modelId,
    },
  );
  results.push(r);
  console.log(
    `${r.pass ? "✓" : "✗"} ${r.id}${r.reason ? `: ${r.reason}` : ""} (${r.facts.toolsCalled.length} tools, ${r.ms} ms)`,
  );
}
const table = summarize(results);
console.log(`\n${values.reference ? "Reference solutions" : modelId}\n${table}`);
if (values.out) {
  mkdirSync(values.out, { recursive: true });
  writeFileSync(
    join(values.out, "eval.json"),
    JSON.stringify({ model: values.reference ? "reference" : modelId, results }, null, 2),
  );
  writeFileSync(join(values.out, "eval.md"), `${table}\n`);
}
process.exit(results.every((r) => r.pass) || !values.reference ? 0 : 1);
