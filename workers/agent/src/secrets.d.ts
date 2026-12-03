// Secrets come from `.dev.vars` locally and from Workers secrets when deployed. `wrangler types`
// sees them only when `.dev.vars` exists (not in CI), so they are declared here as well.
interface Env {
  ROOM_TOKEN_SECRET: string;
  /** Opens BYO Anthropic keys sealed by the web app (Pro). */
  INTEGRATIONS_KEY?: string;
  /** ZeroCanvas's own key for credit-metered turns. Never set locally unless you mean to spend. */
  ANTHROPIC_API_KEY?: string;
  /** "1" (local only): the rule-based mock model instead of the API. */
  ZEROCANVAS_AGENT_MOCK?: string;
}
