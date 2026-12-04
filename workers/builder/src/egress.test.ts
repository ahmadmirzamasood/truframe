import { describe, expect, it } from "vitest";
import { mayFetch, outboundHeaders } from "./egress.ts";

describe("build egress allowlist", () => {
  it("allows npm packages and Google Fonts", () => {
    for (const url of [
      "https://registry.npmjs.org/next/-/next-16.4.6.tgz",
      "https://registry.npmjs.org/@types%2freact",
      "https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap",
      "https://fonts.gstatic.com/s/inter/v18/a.woff2",
    ])
      expect(mayFetch("GET", url), url).toBe(true);
  });

  it("refuses everything else", () => {
    for (const [method, url] of [
      ["GET", "https://example.com/"],
      ["GET", "http://registry.npmjs.org/next"],
      ["GET", "https://registry.npmjs.org:8443/next"],
      ["GET", "https://registry.npmjs.org.evil.com/next"],
      ["GET", "https://registry.npmjs.org/next?leak=1"],
      ["POST", "https://registry.npmjs.org/-/v1/login"],
      ["PUT", "https://registry.npmjs.org/evil"],
      ["GET", "https://fonts.googleapis.com/other"],
      ["GET", "https://fonts.gstatic.com/s/x.woff2?leak=1"],
      ["GET", `https://registry.npmjs.org/${"a".repeat(5000)}`],
      ["GET", "http://169.254.169.254/latest/meta-data"],
    ] as const)
      expect(mayFetch(method, url), url).toBe(false);
  });

  it("forwards no credentials or custom headers", () => {
    const out = outboundHeaders(
      new Headers({ authorization: "Bearer x", cookie: "a=b", "x-leak": "1", accept: "*/*" }),
    );
    expect([...out.keys()]).toEqual(["accept"]);
  });
});
