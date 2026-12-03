import { describe, expect, it } from "vitest";
import worker from "./index.ts";

const env = { ROOM_TOKEN_SECRET: "x".repeat(40) } as unknown as Parameters<typeof worker.fetch>[1];

describe("zerocanvas-agent worker", () => {
  it("answers a health check", async () => {
    const res = await worker.fetch(new Request("http://agent/health"), env);
    expect(await res.json()).toEqual({ worker: "zerocanvas-agent", ok: true });
  });

  it("refuses sockets without a valid room token", async () => {
    const upgrade = { Upgrade: "websocket" };
    expect((await worker.fetch(new Request("http://agent/sessions/p1"), env)).status).toBe(426);
    expect(
      (await worker.fetch(new Request("http://agent/sessions/p1", { headers: upgrade }), env))
        .status,
    ).toBe(401);
    const bad = { ...upgrade, "Sec-WebSocket-Protocol": "zerocanvas.v1, abc.def" };
    expect(
      (await worker.fetch(new Request("http://agent/sessions/p1", { headers: bad }), env)).status,
    ).toBe(401);
  });
});
