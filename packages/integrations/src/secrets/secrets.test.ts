import { describe, expect, it } from "vitest";
import { looksLikeAnthropicKey, openSecret, sealSecret } from "./index.ts";

const KEY = "test-integrations-key-0123456789abcdef";
const bind = { workspaceId: "ws1", provider: "anthropic" };

describe("integration secrets", () => {
  it("round-trips and never stores plaintext", async () => {
    const sealed = await sealSecret("sk-ant-secret-value", KEY, bind);
    expect(sealed).not.toContain("secret-value");
    expect(await openSecret(sealed, KEY, bind)).toBe("sk-ant-secret-value");
    expect(await sealSecret("x", KEY, bind)).not.toBe(await sealSecret("x", KEY, bind));
  });

  it("refuses another workspace, another key or a tampered value", async () => {
    const sealed = await sealSecret("sk-ant-secret-value", KEY, bind);
    expect(await openSecret(sealed, KEY, { ...bind, workspaceId: "ws2" })).toBeNull();
    expect(await openSecret(sealed, `${KEY}x`, bind)).toBeNull();
    expect(await openSecret(`${sealed.slice(0, -2)}AA`, KEY, bind)).toBeNull();
    expect(await openSecret("garbage", KEY, bind)).toBeNull();
    await expect(sealSecret("x", "short", bind)).rejects.toThrow("32");
  });

  it("checks the shape of Anthropic keys", () => {
    expect(looksLikeAnthropicKey("sk-ant-api03-abcdefghijklmnopqrstuvwxyz")).toBe(true);
    expect(looksLikeAnthropicKey("sk-proj-abc")).toBe(false);
  });
});
