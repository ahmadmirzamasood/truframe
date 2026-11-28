/**
 * Browser Rendering (`BROWSER` binding) behind the `Shooter` interface, through
 * `@cloudflare/puppeteer` (the binding's screenshot quick action isn't simulated locally).
 * Scripts are off (the frame is static markup) and every request except inline data is
 * refused, so a page can't make the browser call out.
 */
import puppeteer from "@cloudflare/puppeteer";
import { SCREENSHOT_MAX_HEIGHT, type Shooter } from "./screenshot.ts";

export function browserShooter(binding: BrowserRun): Shooter {
  return async (html, { width, nodeId }) => {
    const browser = await puppeteer.launch(
      binding as unknown as Parameters<typeof puppeteer.launch>[0],
    );
    try {
      const page = await browser.newPage();
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on("request", (req) => {
        if (req.url().startsWith("data:") || req.url() === "about:blank") void req.continue();
        else void req.abort();
      });
      await page.setViewport({ width, height: 800 });
      await page.setContent(html, { waitUntil: "load", timeout: 15_000 });
      if (nodeId) {
        const el = await page.$(`[data-tf-node="${nodeId.replace(/[^A-Za-z0-9_-]/g, "")}"]`);
        if (el) return new Uint8Array(await el.screenshot({ type: "png" }));
      }
      const height = (await page.evaluate("document.documentElement.scrollHeight")) as number;
      return new Uint8Array(
        await page.screenshot({
          type: "png",
          clip: { x: 0, y: 0, width, height: Math.min(Math.max(height, 1), SCREENSHOT_MAX_HEIGHT) },
        }),
      );
    } finally {
      await browser.close();
    }
  };
}
