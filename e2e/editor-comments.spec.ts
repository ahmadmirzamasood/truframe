/**
 * P8-1: comments end to end. Pin a comment on a layer in comment mode (with an @mention),
 * see it live in a second tab through the project room, reply, resolve and reopen; the pin
 * follows its layer when the layer moves to another section, and the thread becomes
 * "detached" when the layer is deleted (and re-attaches on undo). Another user gets 404s (T1).
 */
import { expect, type Page, test } from "@playwright/test";
import { openNewProject, signInWithMock, unique } from "./helpers";

type Doc = {
  pages: { id: string; root: string }[];
  nodes: Record<string, { id: string; tag: string; children?: string[] }>;
};

const readDoc = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __zerocanvasDoc: () => unknown }).__zerocanvasDoc(),
  ) as Promise<Doc>;

const applyOps = (page: Page, ops: unknown[]) =>
  page.evaluate(
    (o) =>
      (window as unknown as { __zerocanvasApply: (x: unknown) => unknown }).__zerocanvasApply(o),
    ops,
  );

const heading = (page: Page) => page.locator('[data-tf-frame="desktop"] h1').first();

async function centerOf(page: Page, locator: ReturnType<Page["locator"]>) {
  const b = await locator.boundingBox();
  if (!b) throw new Error("not visible");
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, box: b };
}

test("pin, mention, live update, reply, resolve; pins follow moves and detach on delete", async ({
  page,
  context,
  browser,
}) => {
  const projectId = await openNewProject(page, context, {
    name: "Comment site",
    templateId: "landing",
  });
  await page.getByRole("tab", { name: "Comments" }).click();
  await expect(page.getByText(/No open comments/)).toBeVisible();

  // A second tab of the same project, to see the thread arrive without a reload.
  const second = await context.newPage();
  await second.goto(`/p/${projectId}`);
  await expect(second.getByTestId("sync-status")).toHaveText("Online");
  await second.getByRole("tab", { name: "Comments" }).click();

  // Comment mode: C, then click the heading.
  await page.getByRole("button", { name: "Add comment" }).click();
  await expect(page.getByRole("button", { name: "Click the canvas…" })).toBeVisible();
  const at = await centerOf(page, heading(page));
  await page.mouse.click(at.x, at.y);
  const box = page.getByRole("textbox", { name: "New comment" });
  await expect(box).toBeFocused();
  await box.pressSequentially("Make this bigger, @");
  const option = page.getByRole("option").first();
  await expect(option).toBeVisible();
  const myName = (await option.textContent()) ?? "";
  await box.press("Enter");
  await expect(box).toHaveValue(`Make this bigger, @${myName} `);
  await page.screenshot({ path: "test-results/comments/composer.png" });
  await box.press("Control+Enter");

  const view = page.getByTestId("comment-thread-view");
  await expect(view.getByTestId("comment-body")).toHaveText(`Make this bigger, @${myName}`);
  const pin = page.getByTestId("comment-pin");
  await expect(pin).toHaveCount(1);
  await expect(pin).toHaveAccessibleName("Comment 1");
  // The pin's tail sits where we clicked.
  const pb = await pin.boundingBox();
  expect(Math.abs((pb?.x ?? 0) - at.x)).toBeLessThan(2);
  expect(Math.abs((pb?.y ?? 0) + (pb?.height ?? 0) - at.y)).toBeLessThan(2);
  await page.screenshot({ path: "test-results/comments/pinned.png" });

  // Live in the other tab, through the room.
  await expect(second.getByTestId("comment-thread")).toHaveCount(1);
  await expect(second.getByTestId("comment-thread")).toContainText("Make this bigger");

  // Reply, and the other tab sees it too.
  const reply = page.getByRole("textbox", { name: "Reply" });
  await reply.fill("And bolder");
  await reply.press("Control+Enter");
  await expect(view.getByTestId("comment")).toHaveCount(2);
  await expect(second.getByTestId("comment-thread")).toContainText("1 reply");

  // Move the heading into the last section: same thread, the pin follows the layer.
  const doc = await readDoc(page);
  const body = doc.nodes[doc.pages[0]?.root ?? ""];
  const h1 = Object.values(doc.nodes).find((n) => n.tag === "h1");
  const last = body?.children?.at(-1);
  if (!h1 || !last) throw new Error("template changed");
  await applyOps(page, [{ op: "moveNode", nodeId: h1.id, parentId: last, index: 0 }]);
  await expect(async () => {
    const moved = await centerOf(page, heading(page));
    const p = await pin.boundingBox();
    // Same offset inside the heading's new box (the click was at its center).
    expect(Math.abs((p?.x ?? 0) - moved.x)).toBeLessThan(2);
    expect(Math.abs((p?.y ?? 0) + (p?.height ?? 0) - moved.y)).toBeLessThan(2);
    expect(Math.abs(moved.y - at.y)).toBeGreaterThan(100);
  }).toPass();
  await expect(pin).toHaveCount(1);
  await page.screenshot({ path: "test-results/comments/after-move.png" });

  // Delete the heading: the thread stays, detached; undo re-attaches it.
  await applyOps(page, [{ op: "deleteNode", nodeId: h1.id }]);
  await expect(pin).toHaveCount(0);
  await expect(view.getByText(/Its layer was deleted/)).toBeVisible();
  await page.getByRole("button", { name: "← All comments" }).click();
  await expect(page.getByTestId("comment-thread")).toContainText("Detached");
  await page.screenshot({ path: "test-results/comments/detached.png" });
  await page.keyboard.press("Control+z");
  await expect(pin).toHaveCount(1);
  await expect(page.getByTestId("comment-thread")).not.toContainText("Detached");

  // Resolve: it leaves Open, shows under Resolved, and can be reopened.
  await page.getByTestId("comment-thread").click();
  await page.getByRole("button", { name: "Resolve" }).click();
  await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  await page.getByRole("button", { name: "← All comments" }).click();
  await expect(page.getByTestId("comment-thread")).toHaveCount(0);
  await expect(second.getByTestId("comment-thread")).toHaveCount(0);
  await page.getByRole("tab", { name: "Resolved" }).click();
  await expect(page.getByTestId("comment-thread")).toHaveCount(1);
  await page.getByTestId("comment-thread").click();
  await page.getByRole("button", { name: "Reopen" }).click();
  await expect(page.getByRole("button", { name: "Resolve" })).toBeVisible();

  // A notification link opens the thread.
  const threads = (await (
    await context.request.get(`/api/projects/${projectId}/comments`)
  ).json()) as {
    threads: { id: string }[];
  };
  const threadId = threads.threads[0]?.id ?? "";
  await second.goto(`/p/${projectId}?comment=${threadId}`);
  await expect(second.getByTestId("comment-thread-view")).toContainText("And bolder");

  // Another user can't read or write this project's comments (T1).
  const origin = new URL(page.url()).origin;
  const other = await browser.newContext({ baseURL: origin });
  const otherPage = await other.newPage();
  await signInWithMock(otherPage, unique("other"));
  const headers = { origin };
  expect((await other.request.get(`/api/projects/${projectId}/comments`)).status()).toBe(404);
  const anchor = { pageId: doc.pages[0]?.id, nodeId: null, breakpoint: "desktop", x: 0, y: 0 };
  expect(
    (
      await other.request.post(`/api/projects/${projectId}/comments`, {
        data: { ...anchor, body: "hi" },
        headers,
      })
    ).status(),
  ).toBe(404);
  expect(
    (
      await other.request.post(`/api/projects/${projectId}/comments/${threadId}/replies`, {
        data: { body: "hi" },
        headers,
      })
    ).status(),
  ).toBe(404);
  expect(
    (
      await other.request.patch(`/api/projects/${projectId}/comments/${threadId}`, {
        data: { resolved: true },
        headers,
      })
    ).status(),
  ).toBe(404);
  // Cross-site writes are refused before anything else.
  expect(
    (
      await context.request.post(`/api/projects/${projectId}/comments`, {
        data: { ...anchor, body: "hi" },
        headers: { origin: "https://evil.example" },
      })
    ).status(),
  ).toBe(403);
  await other.close();
});
