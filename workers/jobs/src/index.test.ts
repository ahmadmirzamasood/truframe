import { describe, expect, it } from "vitest";
import worker from "./index.ts";

describe("zerocanvas-jobs worker", () => {
  it("answers a health check", async () => {
    const res = await worker.fetch();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ worker: "zerocanvas-jobs", ok: true });
  });
});
