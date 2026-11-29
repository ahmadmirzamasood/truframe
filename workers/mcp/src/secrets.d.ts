// Secrets come from `.dev.vars` locally and from Workers secrets when deployed.
interface Env {
  /** Signs the consent hand-off with the web app (and room tokens, which it can't be used as). */
  ROOM_TOKEN_SECRET: string;
}
