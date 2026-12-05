/**
 * What a build may download (SECURITY "Build sandbox", T5): npm packages, and the Google Fonts
 * files `next/font` and Astro Fonts fetch at build time. Read-only, no query on the registry and
 * a short URL, so a build has nowhere to send data.
 */
export const EGRESS_HOSTS = [
  "registry.npmjs.org",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
] as const;

const MAX_URL = 4096;

export function mayFetch(method: string, href: string): boolean {
  if ((method !== "GET" && method !== "HEAD") || href.length > MAX_URL) return false;
  const url = new URL(href);
  if (url.protocol !== "https:" || (url.port && url.port !== "443")) return false;
  if (url.hostname === "registry.npmjs.org") return url.search === "";
  if (url.hostname === "fonts.googleapis.com") return url.pathname === "/css2";
  if (url.hostname === "fonts.gstatic.com")
    return url.pathname.startsWith("/s/") && url.search === "";
  return false;
}

/** Only these request headers leave the sandbox. Google picks the font format by user agent. */
const HEADERS = ["accept", "user-agent", "range"];

export function outboundHeaders(from: Headers): Headers {
  const out = new Headers();
  for (const name of HEADERS) {
    const value = from.get(name);
    if (value && value.length <= 400) out.set(name, value);
  }
  return out;
}

/** Up to three tries: a build that can't download one font fails as a whole. */
export async function withRetry(get: () => Promise<Response>, waitMs = 500): Promise<Response> {
  for (let left = 2; ; left--) {
    try {
      const res = await get();
      if (res.status < 500 || !left) return res;
      await res.body?.cancel();
    } catch (e) {
      if (!left) throw e;
    }
    await new Promise((done) => setTimeout(done, waitMs));
  }
}
