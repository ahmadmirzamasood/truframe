/**
 * The MCP server (PRD F24, ARCHITECTURE §9): the same tools as the built-in agent, each taking
 * a `projectId`, plus `list_projects`. Every call is checked against the grant (workspace,
 * projects, scopes) and the workspace's membership, metered, and — for write tools — audit-logged.
 * The tools themselves run in the agent worker (`AgentTools`), which commits writes to ProjectRoom.
 */

import { McpServer } from "@modelcontextprotocol/server";
import { TOOLS } from "@zerocanvas/agent-tools";
import { limitFor, planForWorkspace } from "@zerocanvas/billing";
import { createDb, forWorkspace, workspacesRepo } from "@zerocanvas/db";
import type { McpGrantProps, RoomClaims } from "@zerocanvas/protocol";
import { z } from "zod";
import { meterMcpCall } from "./meter.ts";

export type ToolCallResult = {
  text: string;
  isError: boolean;
  image?: { mediaType: string; data: string };
  changes: number;
};

export type AgentToolsRpc = {
  callTool(
    claims: Omit<RoomClaims, "v" | "iat" | "exp"> & { v: 1; iat: number; exp: number },
    name: string,
    input: unknown,
    opts: { allowWrite: boolean; txId: string },
  ): Promise<ToolCallResult>;
};

export type McpContext = {
  env: { DB: D1Database; AGENT: AgentToolsRpc };
  props: McpGrantProps;
  clientId: string;
};

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
const error = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });

const projectId = z.string().min(1).max(64).describe("Project id from list_projects");

export function createZeroCanvasServer(ctx: McpContext): McpServer {
  const server = new McpServer({ name: "zerocanvas", version: "1.0.0" });
  const db = createDb(ctx.env.DB as unknown as Parameters<typeof createDb>[0]);
  const { props } = ctx;

  /** The grant still holds: the user is still a member and the project is one they granted. */
  async function access(pid: string | null) {
    const membership = await workspacesRepo(db).membership(props.userId, props.workspaceId);
    if (!membership)
      return { ok: false as const, message: "This connection's workspace is no longer yours." };
    const repos = forWorkspace(db, props.workspaceId);
    const plan = planForWorkspace(membership.workspace);
    if (pid === null) return { ok: true as const, repos, plan, membership, project: null };
    if (!props.projectIds.includes(pid))
      return {
        ok: false as const,
        message: `Project ${pid} isn't shared with this connection. Use list_projects.`,
      };
    const project = await repos.projects.get(pid);
    if (!project)
      return { ok: false as const, message: `Project ${pid} doesn't exist or was deleted.` };
    // Over the plan's project count after a downgrade: readable, not editable (BILLING §4).
    const editable = await repos.projects.isEditable(project.id, limitFor(plan, "projects"));
    return { ok: true as const, repos, plan, membership, project, editable };
  }

  server.registerTool(
    "list_projects",
    {
      description: "Projects this connection may read (and change, with the write scope).",
      inputSchema: z.object({}),
    },
    async () => {
      const a = await access(null);
      if (!a.ok) return error(a.message);
      const metered = await meterMcpCall(a.repos.usage, {
        plan: a.plan,
        clientId: ctx.clientId,
        topups: a.repos.billing,
        tool: "list_projects",
      });
      if (!metered.ok) return error(metered.message);
      const rows = [];
      for (const pid of props.projectIds) {
        const p = await a.repos.projects.get(pid);
        if (p) rows.push(`[${p.id}] ${JSON.stringify(p.name)} ${p.framework}`);
      }
      const scopes = props.scopes.includes("write") ? "read and write" : "read only";
      return {
        content: [
          { type: "text", text: `${rows.join("\n") || "No projects."}\nAccess: ${scopes}.` },
        ],
      };
    },
  );

  for (const tool of TOOLS) {
    const write = tool.kind === "write";
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.input.extend({ projectId }),
        annotations: { readOnlyHint: !write, destructiveHint: tool.name === "delete_nodes" },
      },
      async (args: Record<string, unknown>) => {
        const { projectId: pid, ...input } = args as { projectId: string } & Record<
          string,
          unknown
        >;
        const a = await access(pid);
        if (!a.ok || !a.project) return error(a.ok ? "Project not found." : a.message);
        if (write && !a.editable)
          return error(
            "This project is read-only on the workspace's current plan. Upgrade, or delete a newer project, to edit it.",
          );
        if (write && !props.scopes.includes("write"))
          return error(
            "This connection is read-only. Reconnect and allow changes to edit the design.",
          );
        const metered = await meterMcpCall(a.repos.usage, {
          plan: a.plan,
          clientId: ctx.clientId,
          topups: a.repos.billing,
          tool: tool.name,
        });
        if (!metered.ok) return error(metered.message);
        const txId = `mcp-${crypto.randomUUID()}`;
        const now = Math.floor(Date.now() / 1000);
        const result = await ctx.env.AGENT.callTool(
          {
            v: 1,
            sub: props.userId,
            ws: props.workspaceId,
            pid: a.project.id,
            role: a.editable ? a.membership.role : "viewer",
            plan: a.plan,
            framework: a.project.framework,
            templateId:
              (["blank", "landing", "portfolio", "saas"] as const).find(
                (t) => t === a.project?.templateId,
              ) ?? "blank",
            iat: now,
            exp: now + 300,
          },
          tool.name,
          input,
          { allowWrite: props.scopes.includes("write"), txId },
        );
        if (write)
          await a.repos.audit.record({
            actorUserId: props.userId,
            action: "mcp.write",
            targetType: "project",
            targetId: a.project.id,
            meta: {
              tool: tool.name,
              client: ctx.clientId.slice(0, 200),
              ok: !result.isError,
              changes: result.changes,
              txId,
            },
          });
        const content: Content[] = [{ type: "text", text: result.text }];
        if (result.image)
          content.unshift({
            type: "image",
            data: result.image.data,
            mimeType: result.image.mediaType,
          });
        return { content, isError: result.isError };
      },
    );
  }
  return server;
}
