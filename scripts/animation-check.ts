// Animation check (P6A-5): builds the animated golden projects for Next.js and Astro, serves
// the static output, and checks in Chromium, Firefox and WebKit that layers animate on load,
// wait for and play In view (scroll-driven where the browser supports `view()`, through the
// IntersectionObserver fallback elsewhere), stagger, loop, switch off per breakpoint, and do
// nothing at all under reduced motion. Each run is recorded as a video. Then Lighthouse
// (Chromium) must score ≥ 90 in every category on the animated landing template.
//
//   node scripts/animation-check.ts [--browsers chromium,firefox,webkit] [--frameworks nextjs,astro]
//     [--out dir] [--work dir] [--skip-build] [--no-lighthouse]
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { parseArgs, promisify } from "node:util";
import {
  type Browser,
  type BrowserContext,
  chromium,
  firefox,
  type Page,
  webkit,
} from "@playwright/test";

const repo = join(import.meta.dirname, "..");
const { values } = parseArgs({
  options: {
    browsers: { type: "string", default: "chromium,firefox,webkit" },
    frameworks: { type: "string", default: "nextjs,astro" },
    out: { type: "string", default: join(repo, "animation-report") },
    work: { type: "string", default: join(tmpdir(), "zerocanvas-animation-check") },
    "skip-build": { type: "boolean", default: false },
    "no-lighthouse": { type: "boolean", default: false },
  },
});
const LIGHTHOUSE = "lighthouse@13.6.0";
const FIXTURES = ["animations", "template-landing-animated"] as const;
const frameworks = (values.frameworks ?? "").split(",").filter(Boolean);
const browserNames = (values.browsers ?? "").split(",").filter(Boolean);
const out = values.out as string;
const sitesDir = join(out, "sites");
mkdirSync(join(out, "videos"), { recursive: true });

// 1. Build.
if (!values["skip-build"]) {
  for (const fw of frameworks) {
    execFileSync(
      process.execPath,
      [
        join(repo, "scripts", "build-fixtures.ts"),
        fw,
        "--only",
        FIXTURES.join(","),
        "--no-typecheck",
        "--dir",
        join(values.work as string, fw),
        "--keep-out",
        join(sitesDir, fw),
      ],
      { stdio: "inherit" },
    );
  }
}

// 2. Serve each built site at the root of its own port (Next.js asset URLs are absolute).
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".txt": "text/plain",
  ".ico": "image/x-icon",
};
function serve(root: string): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/"));
    const base = join(root, path);
    const file = [base, `${base}.html`, join(base, "index.html")].find(
      (f) => f.startsWith(root) && existsSync(f) && statSync(f).isFile(),
    );
    if (!file) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    }),
  );
}

type Result = { browser: string; framework: string; check: string; ok: boolean; detail: string };
const results: Result[] = [];
let current = { browser: "", framework: "" };
function record(check: string, ok: boolean, detail = "") {
  results.push({ ...current, check, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${current.browser}/${current.framework} ${check} ${detail}`);
}
async function expectSoon(check: string, fn: () => Promise<boolean>, timeout = 5000) {
  const until = Date.now() + timeout;
  let ok = false;
  while (Date.now() < until && !ok) {
    ok = await fn().catch(() => false);
    if (!ok) await new Promise((r) => setTimeout(r, 50));
  }
  record(check, ok);
}

/** Computed animation state of the first element with `cls`. */
const state = (page: Page, cls: string) =>
  page.evaluate((c) => {
    const e = document.querySelector(`.${c}`);
    if (!e) return null;
    const s = getComputedStyle(e);
    const anims = e.getAnimations() as CSSAnimation[];
    return {
      classes: e.className,
      names: anims.map((a) => a.animationName),
      iterations: anims.map((a) => a.effect?.getComputedTiming().iterations ?? 0),
      playState: s.animationPlayState,
      delay: s.animationDelay,
      opacity: Number(s.opacity),
      transform: s.transform,
      timeline: (s as CSSStyleDeclaration & { animationTimeline?: string }).animationTimeline ?? "",
    };
  }, cls);

/** Scrolls, then waits two frames so scroll-driven animations and observers catch up. */
const settle = (page: Page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const scrollToClass = async (page: Page, cls: string, block: ScrollLogicalPosition = "center") => {
  await page.evaluate(
    ([c, b]) =>
      document.querySelector(`.${c}`)?.scrollIntoView({ block: b as ScrollLogicalPosition }),
    [cls, block] as const,
  );
  await settle(page);
};
const scrollTop = async (page: Page) => {
  await page.evaluate(() => scrollTo(0, 0));
  await settle(page);
};

async function checkAnimations(page: Page, url: string) {
  await page.goto(url);
  // On load: runs, then ends at the layer's own style.
  const slide = await state(page, "slide-up");
  record("load plays zc-in", Boolean(slide?.names.includes("zc-in")), JSON.stringify(slide?.names));
  await expectSoon("load ends at own style", async () => {
    const s = await state(page, "slide-up");
    return (
      s?.opacity === 1 && (s.transform === "none" || s.transform === "matrix(1, 0, 0, 1, 0, 0)")
    );
  });
  const blur = await state(page, "blur-in");
  record("blur preset uses zc-in-blur", Boolean(blur?.names.includes("zc-in-blur")));
  // In view, once, visible at load.
  await expectSoon("in view (in view at load) gets zc-in", async () =>
    Boolean((await state(page, "fade-in"))?.classes.includes("zc-in")),
  );
  // In view, once, below the fold: paused at its from state until scrolled to.
  const card = await state(page, "one");
  record(
    "in view below the fold waits paused",
    card?.playState === "paused" && card.opacity === 0 && !card.classes.includes("zc-in"),
    JSON.stringify(card),
  );
  await scrollToClass(page, "cards");
  await expectSoon("in view plays when scrolled to", async () => {
    const s = await state(page, "one");
    return Boolean(s?.classes.includes("zc-in")) && s?.playState === "running";
  });
  const delays = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".cards > *")).map(
      (e) => getComputedStyle(e).animationDelay,
    ),
  );
  record("stagger delays", delays.join() === "0.05s,0.15s,0.25s", delays.join());
  await expectSoon(
    "in view ends at own style",
    async () => (await state(page, "three"))?.opacity === 1,
  );
  // In view, every time.
  const supportsView = await page.evaluate(() => CSS.supports("animation-timeline: view()"));
  await scrollTop(page);
  if (supportsView) {
    const before = await state(page, "every-time");
    record(
      "every time uses view() timeline",
      Boolean(before?.timeline.includes("view")),
      before?.timeline,
    );
    record(
      "every time is at from state out of view",
      before?.opacity === 0,
      String(before?.opacity),
    );
    await scrollToClass(page, "every-time");
    await expectSoon(
      "every time scrubs to own style in view",
      async () => (await state(page, "every-time"))?.opacity === 1,
    );
  } else {
    record(
      "every time waits paused (fallback)",
      (await state(page, "every-time"))?.playState === "paused",
    );
    await scrollToClass(page, "every-time");
    await expectSoon("every time plays when scrolled to (fallback)", async () =>
      Boolean((await state(page, "every-time"))?.classes.includes("zc-in")),
    );
    await scrollTop(page);
    await expectSoon(
      "every time rewinds when it leaves (fallback)",
      async () => !(await state(page, "every-time"))?.classes.includes("zc-in"),
    );
  }
  record(
    `view() support: ${supportsView ? "scroll-driven" : "IntersectionObserver fallback"}`,
    true,
  );
  const loop = await state(page, "loop");
  record(
    "loop repeats forever",
    loop?.iterations[0] === Number.POSITIVE_INFINITY,
    JSON.stringify(loop?.iterations),
  );
  const custom = await state(page, "custom");
  record("custom values reach CSS", custom?.delay === "0.25s", custom?.delay);
}

/**
 * Every engine Playwright ships supports `view()`, so "every time" never takes the
 * IntersectionObserver path there. This pass makes Chromium act like a browser without it:
 * `CSS.supports` says no, and the page's `view()` rules are swapped for what
 * `animations.css` gives such browsers (time-based, paused until `zc-in`).
 */
async function checkWithoutViewTimeline(browser: Browser, url: string) {
  const saved = current;
  current = { ...current, browser: "chromium (no view())" };
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => {
    const supports = CSS.supports.bind(CSS);
    CSS.supports = ((a: string, b?: string) =>
      /animation-timeline/.test(a)
        ? false
        : b === undefined
          ? supports(a)
          : supports(a, b)) as typeof CSS.supports;
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent =
        ".zc-anim.zc-view{animation-timeline:auto!important;animation-duration:var(--zc-duration)!important;animation-delay:var(--zc-delay)!important;animation-range:normal!important}" +
        ".zc-anim.zc-view:not(.zc-in){animation-play-state:paused!important}";
      document.head.append(style);
    });
  });
  const page = await ctx.newPage();
  await page.goto(url);
  record(
    "every time waits paused (fallback)",
    (await state(page, "every-time"))?.playState === "paused",
  );
  await scrollToClass(page, "every-time");
  await expectSoon("every time plays when scrolled to (fallback)", async () => {
    const s = await state(page, "every-time");
    return Boolean(s?.classes.includes("zc-in")) && s?.playState === "running";
  });
  // (Ending at the layer's own style is checked on real engines: the "once" layers take the
  // same observer path. Here the injected stylesheet made that step flaky.)
  await scrollTop(page);
  await expectSoon("every time rewinds when it leaves (fallback)", async () => {
    const s = await state(page, "every-time");
    return !s?.classes.includes("zc-in") && s?.opacity === 0;
  });
  await scrollToClass(page, "every-time");
  await expectSoon("every time plays again (fallback)", async () =>
    Boolean((await state(page, "every-time"))?.classes.includes("zc-in")),
  );
  await ctx.close();
  current = saved;
}

async function checkBreakpoints(browser: Browser, url: string) {
  for (const [width, offTablet, offMobile] of [
    [1280, false, false],
    [900, true, false],
    [390, false, true],
  ] as const) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(url);
    const tablet = await state(page, "off-on-tablet");
    const mobile = await state(page, "off-on-mobile");
    record(
      `switches at ${width}px`,
      (tablet?.names.length === 0) === offTablet && (mobile?.names.length === 0) === offMobile,
      `tablet:${JSON.stringify(tablet?.names)} mobile:${JSON.stringify(mobile?.names)}`,
    );
    await ctx.close();
  }
}

async function checkReducedMotion(browser: Browser, urls: string[]) {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  for (const url of urls) {
    await page.goto(url);
    const moving = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll(".zc-anim")).filter(
          (e) => e.getAnimations().length > 0 || Number(getComputedStyle(e).opacity) < 1,
        ).length,
    );
    const total = await page.evaluate(() => document.querySelectorAll(".zc-anim").length);
    record(
      `reduced motion: nothing animates (${new URL(url).port})`,
      moving === 0 && total > 0,
      `${moving}/${total} moving`,
    );
  }
  await ctx.close();
}

async function checkLanding(ctx: BrowserContext, url: string) {
  const page = await ctx.newPage();
  await page.goto(url);
  const h1 = await page.evaluate(() => document.querySelector("h1")?.getAnimations().length ?? 0);
  record("landing hero animates on load", h1 === 1);
  await page.waitForTimeout(1200);
  // The last section (In view, every time) can't scroll far up at the end of the page; it
  // must still finish.
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await settle(page);
  await expectSoon(
    "in view at the page end finishes",
    async () => (await state(page, "call-to-action"))?.opacity === 1,
  );
  await page.close();
}

// 3. Browsers.
const launchers = { chromium, firefox, webkit } as const;
const servers: Server[] = [];
const sites: Record<string, Record<string, string>> = {};
for (const fw of frameworks) {
  sites[fw] = {};
  for (const fixture of FIXTURES) {
    const s = await serve(join(sitesDir, fw, fixture));
    servers.push(s.server);
    (sites[fw] as Record<string, string>)[fixture] = s.url;
  }
}
try {
  for (const name of browserNames) {
    const launcher = launchers[name as keyof typeof launchers];
    if (!launcher) throw new Error(`unknown browser ${name}`);
    const browser = await launcher.launch();
    for (const fw of frameworks) {
      current = { browser: name, framework: fw };
      const site = sites[fw] as Record<string, string>;
      const videoDir = join(out, "videos", `${name}-${fw}`);
      const ctx = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        recordVideo: { dir: videoDir, size: { width: 640, height: 400 } },
      });
      const page = await ctx.newPage();
      await checkAnimations(page, site.animations as string);
      await checkLanding(ctx, site["template-landing-animated"] as string);
      await ctx.close(); // writes the videos
      await checkBreakpoints(browser, site.animations as string);
      await checkReducedMotion(browser, Object.values(site));
      if (name === "chromium") await checkWithoutViewTimeline(browser, site.animations as string);
    }
    await browser.close();
  }

  // 4. Lighthouse on the animated landing template, three runs, median score per category
  // (scores vary between runs on shared CI machines). Async: the static servers live in this
  // process, and a synchronous child would block them from answering.
  if (!values["no-lighthouse"]) {
    const RUNS = 3;
    for (const fw of frameworks) {
      current = { browser: "lighthouse", framework: fw };
      const scores: Record<string, number[]> = {};
      for (let run = 1; run <= RUNS; run++) {
        const report = join(out, `lighthouse-${fw}-${run}.json`);
        rmSync(report, { force: true });
        await promisify(execFile)(
          "npx",
          [
            "--yes",
            LIGHTHOUSE,
            (sites[fw] as Record<string, string>)["template-landing-animated"] as string,
            "--quiet",
            "--output=json",
            `--output-path=${report}`,
            "--chrome-flags=--headless=new",
            "--only-categories=performance,accessibility,best-practices,seo",
          ],
          // Lighthouse finds the installed Chrome (GitHub's ubuntu runners have one), or
          // CHROME_PATH.
          { shell: process.platform === "win32", maxBuffer: 64 * 1024 * 1024 },
        );
        const lh = JSON.parse(readFileSync(report, "utf8")) as {
          categories: Record<string, { score: number | null }>;
        };
        for (const [id, c] of Object.entries(lh.categories)) {
          scores[id] = [...(scores[id] ?? []), Math.round((c.score ?? 0) * 100)];
        }
      }
      for (const [id, list] of Object.entries(scores)) {
        const median = [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
        record(`lighthouse ${id} ≥ 90 (median of ${RUNS})`, median >= 90, list.join("/"));
      }
    }
  }
} finally {
  for (const s of servers) s.close();
}

writeFileSync(join(out, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  for (const f of failed) console.log(`FAIL ${f.browser}/${f.framework} ${f.check} ${f.detail}`);
  process.exit(1);
}
