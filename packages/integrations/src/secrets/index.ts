/**
 * Integration secrets at rest (SECURITY: "integration tokens encrypted at rest"). AES-256-GCM
 * with a key derived (HKDF-SHA-256) from `INTEGRATIONS_KEY`, a Workers secret held by the web
 * app (which stores keys) and the agent worker (which uses them). The workspace id and provider
 * are bound as additional data, so a sealed value copied to another row doesn't open.
 * Format: `v1.<base64url iv>.<base64url ciphertext+tag>`.
 */
const enc = new TextEncoder();

const b64u = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};
const fromB64u = (s: string) => {
  const bin = atob(s.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function keyFrom(secret: string): Promise<CryptoKey> {
  if (secret.length < 32) throw new Error("INTEGRATIONS_KEY must be at least 32 characters");
  const base = await crypto.subtle.importKey("raw", enc.encode(secret), "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(32),
      info: enc.encode("truframe integrations v1"),
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export type SecretBinding = { workspaceId: string; provider: string };
const aad = (b: SecretBinding) => enc.encode(`${b.workspaceId}\n${b.provider}`);

export async function sealSecret(
  plaintext: string,
  secret: string,
  bind: SecretBinding,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(bind) },
    await keyFrom(secret),
    enc.encode(plaintext),
  );
  return `v1.${b64u(iv)}.${b64u(new Uint8Array(data))}`;
}

/** The plaintext, or null if the value is malformed, tampered with or bound elsewhere. */
export async function openSecret(
  sealed: string,
  secret: string,
  bind: SecretBinding,
): Promise<string | null> {
  const [v, iv, data] = sealed.split(".");
  if (v !== "v1" || !iv || !data) return null;
  try {
    const out = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64u(iv), additionalData: aad(bind) },
      await keyFrom(secret),
      fromB64u(data),
    );
    return new TextDecoder().decode(out);
  } catch {
    return null;
  }
}

/** Anthropic API keys look like `sk-ant-…`; checked before storing. */
export function looksLikeAnthropicKey(key: string): boolean {
  return /^sk-ant-[A-Za-z0-9_-]{20,200}$/.test(key);
}
