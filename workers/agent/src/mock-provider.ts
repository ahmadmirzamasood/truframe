/**
 * A rule-based stand-in for the model, for local dev and e2e (`ZEROCANVAS_AGENT_MOCK=1`, local
 * only). It understands a few phrases so the Agent tab can be exercised without a key:
 * "add a hero", "make it blue" (with a selection), "publish" (tries a tool that doesn't
 * exist, to show the refusal), and "slow" (waits, so Stop can be tested).
 */
import type { ModelProvider, ModelRequest, ModelResponse } from "./provider.ts";
import { reply, toolCalls } from "./provider.ts";

const lastUserText = (req: ModelRequest): string | null => {
  const last = req.messages[req.messages.length - 1];
  return last?.role === "user" && typeof last.content === "string" ? last.content : null;
};

export class MockProvider implements ModelProvider {
  readonly ownKey = false;

  async call(req: ModelRequest, opts: { signal: AbortSignal; onText: (delta: string) => void }) {
    const text = lastUserText(req);
    let res: ModelResponse;
    if (text === null) {
      const last = req.messages[req.messages.length - 1];
      const failed =
        Array.isArray(last?.content) &&
        last.content.some((b) => b.type === "tool_result" && b.is_error === true);
      res = reply(
        failed
          ? "I can't do that from here. Publishing and other account actions are yours to do from the editor."
          : "Done. I've made the change; you can undo the whole turn from here.",
      );
    } else if (/which skills/i.test(text)) {
      const names = [...req.system[0].matchAll(/<skill name="([^"]+)"/g)].map((m) => m[1]);
      res = reply(names.length ? `Active skills: ${names.join(", ")}.` : "No skills are active.");
    } else if (/slow/i.test(text)) {
      opts.onText("Working on it…");
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, 15_000);
        opts.signal.addEventListener("abort", () => {
          clearTimeout(t);
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
      res = reply("Finished the slow task.");
    } else if (/hero/i.test(text)) {
      const body = /body=([A-Za-z0-9_-]+)/.exec(req.system[1])?.[1] ?? "";
      res = toolCalls(
        [
          {
            name: "insert_nodes",
            input: {
              parentId: body,
              index: 0,
              jsx:
                '<Stack name="Agent hero" tag="section" padding="96 32" gap={16} align="center" fill="#eef2ff">' +
                '<Text tag="h2" fontSize={48} fontWeight={700} mobile:fontSize={32}>Made by the agent</Text>' +
                '<Text textColor="#4b5563">A section added from the Agent tab.</Text></Stack>',
            },
          },
        ],
        undefined,
        "Adding a hero section at the top of the page.",
      );
    } else if (/blue/i.test(text)) {
      const selected = /selection=([A-Za-z0-9_,-]+)/.exec(req.system[1])?.[1]?.split(",")[0];
      res = selected
        ? toolCalls([
            {
              name: "update_node",
              input: { nodeId: selected, style: { desktop: { fill: "#2563eb" } } },
            },
          ])
        : reply("Select a layer first, then ask again.");
    } else if (/publish/i.test(text)) {
      res = toolCalls([{ name: "publish_site", input: {} }]);
    } else {
      res = reply(
        "I'm the local mock agent. Try “add a hero” or select a layer and say “make it blue”.",
      );
    }
    for (const b of res.content) if (b.type === "text") opts.onText(b.text);
    return res;
  }
}
