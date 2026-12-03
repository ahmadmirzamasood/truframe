/**
 * P7-3: the screenshot tool's Browser Rendering path matches the canvas. The HTML is what the
 * canvas draws (`renderFrame` + the golden compiler CSS and tokens); it is photographed by the
 * local Browser Rendering binding (inside the agent worker, Wrangler harness) and by Playwright
 * Chromium as the canvas parity check does. The PNGs must differ by < 1% per page and breakpoint.
 *
 * Needs a browser Miniflare can launch: runs when ZEROCANVAS_BROWSER_TESTS=1 (CI job
 * canvas-parity, or Docker locally). On this project's Windows machines Wrangler's downloaded
 * Chrome can't be started (MEMORY 2026-11-29).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { activeBreakpoints, parseDocument } from "@zerocanvas/model";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestHarness } from "wrangler";
import { pngSize, screenshotHtml } from "./screenshot.ts";

const MAX_DIFF = 0.01;
const FIXTURES = ["template-landing", "hero-responsive", "borders-and-effects", "grid-gallery"];
const root = join(import.meta.dirname, "..", "..", "..");
const enabled = process.env.ZEROCANVAS_BROWSER_TESTS === "1";

function golden(name: string) {
  const dir = join(root, "fixtures", "compiler", name);
  const doc = parseDocument(JSON.parse(readFileSync(join(dir, "input.json"), "utf8")));
  const exp = join(dir, "expected", "nextjs");
  const out = JSON.parse(readFileSync(join(exp, "output.json"), "utf8"));
  const files = { "app/tokens.css": readFileSync(join(exp, "files", "app", "tokens.css"), "utf8") };
  return {
    doc: { ...doc, framework: "nextjs" as const },
    output: { css: out.css, instanceCss: out.instanceCss, files },
  };
}

function diffRatio(a: PNG, b: PNG): number {
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const pad = (img: PNG) => {
    if (img.width === width && img.height === height) return img;
    const out = new PNG({ width, height });
    out.data.fill(255);
    PNG.bitblt(img, out, 0, 0, img.width, img.height, 0, 0);
    return out;
  };
  return (
    pixelmatch(pad(a).data, pad(b).data, null, width, height, { threshold: 0.1 }) / (width * height)
  );
}

describe.runIf(enabled)("screenshot tool via Browser Rendering", () => {
  const secrets = { ROOM_TOKEN_SECRET: "x".repeat(40) };
  const server = createTestHarness({
    root: join(import.meta.dirname, "..", ".."),
    workers: [
      { configPath: "agent/wrangler.jsonc", secrets },
      // The agent's PROJECT_ROOM binding needs its host worker to exist.
      { configPath: "realtime/wrangler.jsonc", secrets },
    ],
  });
  let browser: Awaited<ReturnType<typeof chromium.launch>>;

  beforeAll(async () => {
    await server.listen();
    browser = await chromium.launch();
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server.close();
  });

  const shoot = async (html: string, width: number, nodeId?: string) => {
    const res = await server.fetch("/dev/screenshot", {
      method: "POST",
      body: JSON.stringify({ html, width, nodeId }),
    });
    expect(
      res.status,
      await res
        .clone()
        .text()
        .catch(() => ""),
    ).toBe(200);
    return new Uint8Array(await res.arrayBuffer());
  };

  for (const name of FIXTURES) {
    it(`matches the canvas frame: ${name}`, async () => {
      const { doc, output } = golden(name);
      for (const page of doc.pages) {
        for (const breakpoint of activeBreakpoints(doc.breakpoints)) {
          const width = doc.breakpoints[breakpoint]?.width ?? 0;
          const html = screenshotHtml(doc, output, { pageId: page.id, breakpoint });
          const png = await shoot(html, width);
          expect(pngSize(png).width).toBe(width);
          const tab = await browser.newPage({ viewport: { width, height: 800 } });
          await tab.setContent(html);
          const canvas = PNG.sync.read(
            await tab.screenshot({ fullPage: true, animations: "disabled" }),
          );
          await tab.close();
          const ratio = diffRatio(PNG.sync.read(Buffer.from(png)), canvas);
          console.log(`${name} ${page.path} ${breakpoint}: ${(ratio * 100).toFixed(3)}% differ`);
          expect(ratio, `${name} ${page.path} ${breakpoint}`).toBeLessThan(MAX_DIFF);
        }
      }
    }, 300_000);
  }

  it("crops to one layer", async () => {
    const { doc, output } = golden("template-landing");
    const page = doc.pages[0];
    const body = doc.nodes[page?.root as string];
    const first = body?.type === "frame" ? body.children[0] : undefined;
    const html = screenshotHtml(doc, output, { pageId: page?.id as string, breakpoint: "desktop" });
    const size = pngSize(await shoot(html, 1200, first));
    expect(size.width).toBeLessThanOrEqual(1200);
    expect(size.height).toBeLessThan(2000);
  }, 120_000);
});

describe("screenshot HTML", () => {
  it("is the canvas frame with the compiler's tokens and no script", () => {
    const { doc, output } = golden("template-landing");
    const html = screenshotHtml(doc, output, {
      pageId: doc.pages[0]?.id as string,
      breakpoint: "mobile",
    });
    expect(html).toContain('data-zc-frame="mobile"');
    expect(html).toContain("--");
    expect(html).not.toMatch(/<script/i);
  });
});
