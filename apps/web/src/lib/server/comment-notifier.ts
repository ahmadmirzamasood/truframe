import "server-only";
import type { Notifier } from "./comments";
import { getServerContext } from "./context";

/** Comment emails go through Resend, or the dev outbox locally. */
export async function commentNotifier(): Promise<Notifier> {
  const { authEnv, email } = await getServerContext();
  return { appUrl: new URL(authEnv.BETTER_AUTH_URL).origin, send: (m) => email.send(m) };
}
