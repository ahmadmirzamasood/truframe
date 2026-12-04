/**
 * ZeroCanvas's remote MCP server (PRD F24, ARCHITECTURE §9, P7-6): streamable HTTP at `/mcp`,
 * behind OAuth 2.1 (`@cloudflare/workers-oauth-provider`, PKCE, short-lived access tokens with
 * rotating refresh tokens). This worker is both the authorization server and the resource.
 *
 * Consent: `/authorize` parses the client's request, opens a consent transaction bound to this
 * browser, and sends the user to the app's consent page with a signed consent request. The app
 * (where the user is signed in) sends them back to `/authorize/callback` with a signed grant
 * naming the workspace, projects and scopes they chose; only then is the authorization completed.
 * Only Worker entrypoints may be exported from this module.
 */

import { env as globalEnv } from "cloudflare:workers";
import {
  AuthorizationError,
  type OAuthHelpers,
  OAuthProvider,
} from "@cloudflare/workers-oauth-provider";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { limitFor, planForWorkspace } from "@zerocanvas/billing";
import { createDb, workspacesRepo } from "@zerocanvas/db";
import {
  type McpGrantProps,
  type McpScope,
  redactLogs,
  signMcpConsentRequest,
  verifyMcpConsentGrant,
} from "@zerocanvas/protocol";
import { type AgentToolsRpc, createZeroCanvasServer } from "./server.ts";

type McpEnv = Env & { ROOM_TOKEN_SECRET: string; OAUTH_PROVIDER: OAuthHelpers };

redactLogs();

const SCOPES = ["read", "write", "offline_access"];

function page(status: number, title: string, body: string): Response {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><body style="font:16px system-ui;max-width:32rem;margin:4rem auto"><h1>${esc(title)}</h1><p>${esc(body)}</p></body>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY" } },
  );
}

function withHeaders(res: Response, extra: Headers): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of extra) out.headers.append(k, v);
  return out;
}

async function authorize(request: Request, env: McpEnv): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const authRequest = await oauth.parseAuthRequest(request);
  const described = await oauth.describeConsent(authRequest);
  const tx = await oauth.beginConsent(authRequest);
  const scopes = authRequest.scope.filter((s): s is McpScope => s === "read" || s === "write");
  const token = await signMcpConsentRequest(
    {
      rid: tx.handle,
      client: described.clientName.slice(0, 200),
      redirectHost: described.redirectHost.slice(0, 253),
      scopes: scopes.length ? scopes : ["read"],
    },
    env.ROOM_TOKEN_SECRET,
  );
  const consent = new URL("/mcp/consent", env.ZEROCANVAS_APP_URL);
  consent.searchParams.set("request", token);
  return withHeaders(Response.redirect(consent.toString(), 302), tx.headers);
}

async function callback(request: Request, env: McpEnv): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const token = new URL(request.url).searchParams.get("grant") ?? "";
  const grant = await verifyMcpConsentGrant(token, env.ROOM_TOKEN_SECRET);
  if (!grant) return page(400, "This link expired", "Start connecting again from your MCP client.");
  if (!grant.allow) {
    const denied = await oauth.denyConsent(request, grant.rid);
    return withHeaders(Response.redirect(denied.redirectTo, 302), denied.headers);
  }
  const db = createDb(env.DB as unknown as Parameters<typeof createDb>[0]);
  const membership = await workspacesRepo(db).membership(grant.sub, grant.ws);
  if (!membership) return page(403, "No access", "You aren't a member of that workspace.");
  const approved = await oauth.approveConsent(request, grant.rid, {
    scope: [...grant.scopes, "offline_access"],
  });
  // Connected clients per workspace (BILLING §3): count this user's other clients there.
  const max = limitFor(planForWorkspace(membership.workspace), "mcpClients");
  const grants = await oauth.listUserGrants(grant.sub);
  const others = new Set(
    grants.items
      .filter(
        (g) => g.metadata?.workspaceId === grant.ws && g.clientId !== approved.request.clientId,
      )
      .map((g) => g.clientId),
  );
  if (others.size >= max)
    return page(
      403,
      "Too many connected clients",
      `Your plan allows ${max} connected MCP client${max === 1 ? "" : "s"} per workspace. Disconnect one, then try again.`,
    );
  const props: McpGrantProps = {
    userId: grant.sub,
    workspaceId: grant.ws,
    projectIds: grant.projects,
    scopes: grant.scopes,
  };
  const { redirectTo } = await oauth.completeAuthorization({
    request: approved.request,
    userId: grant.sub,
    metadata: { workspaceId: grant.ws },
    scope: approved.request.scope,
    props,
  });
  return withHeaders(Response.redirect(redirectTo, 302), approved.headers);
}

const defaultHandler = {
  async fetch(request: Request, env: McpEnv): Promise<Response> {
    const { pathname } = new URL(request.url);
    try {
      if (pathname === "/" || pathname === "/health")
        return Response.json({ worker: "zerocanvas-mcp", ok: true });
      if (pathname === "/authorize") return await authorize(request, env);
      if (pathname === "/authorize/callback") return await callback(request, env);
    } catch (e) {
      if (!(e instanceof AuthorizationError)) throw e;
      if (e.redirectTo) return Response.redirect(e.redirectTo, 302);
      return page(400, "Can't connect", e.description ?? "The request was invalid.");
    }
    return new Response("Not found", { status: 404 });
  },
};

const apiHandler = {
  async fetch(request: Request, env: McpEnv, execution: ExecutionContext): Promise<Response> {
    // The provider passes the grant's props and the verified token (`auth`).
    const ctx = execution as ExecutionContext<McpGrantProps> & {
      auth: { clientId?: string; scope: string[] };
    };
    const props = ctx.props;
    // A token's scopes can only narrow the grant; take the stricter of the two.
    const scopes = props.scopes.filter((s) => ctx.auth.scope.includes(s));
    if (!scopes.includes("read")) return new Response("insufficient_scope", { status: 403 });
    const handler = createMcpHandler(() =>
      createZeroCanvasServer({
        env: { DB: env.DB, AGENT: env.AGENT as unknown as AgentToolsRpc },
        props: { ...props, scopes },
        clientId: ctx.auth.clientId ?? "unknown",
      }),
    );
    return handler.fetch(request);
  },
};

const base = (globalEnv as unknown as { ZEROCANVAS_MCP_URL: string }).ZEROCANVAS_MCP_URL;

export default new OAuthProvider<McpEnv>({
  apiRoute: "/mcp",
  apiHandler,
  defaultHandler,
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/oauth/token",
  clientRegistrationEndpoint: "/oauth/register",
  scopesSupported: SCOPES,
  requiredScopes: ["read"],
  clientIdMetadataDocumentEnabled: true,
  // Short-lived access, rotating refresh (SECURITY: MCP row).
  accessTokenTTL: 60 * 60,
  refreshTokenTTL: 30 * 24 * 60 * 60,
  resourceMetadata: { resource: `${base}/mcp`, authorization_servers: [base] },
});
