/**
 * P8-2: History end to end. An agent turn becomes its own revision (live in the History tab);
 * a revision opens read-only on the canvas; Compare lists what changed; Restore brings the
 * old version back as a new revision while every older revision stays, and Undo takes the
 * restore back. Another user can't list or download this project's revisions (T1).
 */
import { expect, type Page, test } from "@playwright/test";
import { openNewProject, signInWithMock, unique } from "./helpers";

type Doc = { nodes: Record<string, { id: string; tag: string }> };
const readDoc = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __truframeDoc: () => unknown }).__truframeDoc(),
  ) as Promise<Doc>;
const applyOps = (page: Page, ops: unknown[]) =>
  page.evaluate(
    (o) => (window as unknown as { __truframeApply: (x: unknown) => unknown }).__truframeApply(o),
    ops,
  );
const frame = (page: Page) => page.locator('[data-tf-frame="desktop"]');

test("agent revisions, preview, compare, non-destructive restore and undo", async ({
  page,
  context,
  browser,
}) => {
  const projectId = await openNewProject(page, context, {
    name: "History site",
    templateId: "landing",
  });
  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByText(/No saved versions yet/)).toBeVisible();

  // An agent turn is its own revision, and it shows up live.
  await page.getByRole("tab", { name: "Agent" }).click();
  const box = page.getByRole("textbox", { name: "Message the agent" });
  // The placeholder appears once the agent's socket is open.
  await expect(box).toHaveAttribute("placeholder", "Describe a change…");
  await box.fill("Add a hero section");
  await box.press("Enter");
  await expect(frame(page).getByText("Made by the agent")).toBeVisible();
  await page.getByRole("tab", { name: "History" }).click();
  const versions = page.getByTestId("history-version");
  await expect(versions.filter({ hasText: "Add a hero section" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Agent for / })).toBeVisible();

  // Later edit (not yet saved as a revision): the template's heading is deleted.
  const h1 = Object.values((await readDoc(page)).nodes).find((n) => n.tag === "h1");
  if (!h1) throw new Error("template changed");
  await applyOps(page, [{ op: "deleteNode", nodeId: h1.id }]);
  await expect(frame(page).locator("h1")).toHaveCount(0);

  // Preview the agent's version: read-only, heading back on the canvas.
  await versions.filter({ hasText: "Add a hero section" }).click();
  await expect(page.getByTestId("viewing-version")).toBeVisible();
  await expect(frame(page).locator("h1")).toHaveCount(1);
  // Read-only: nothing can be inserted while an old version is shown.
  await expect(
    page
      .getByRole("toolbar", { name: /insert/i })
      .getByRole("button")
      .first(),
  ).toBeDisabled();
  await page.screenshot({ path: "test-results/history/preview.png" });

  // Compare the agent's version with the current one.
  await page.getByRole("button", { name: "Compare" }).click();
  await versions.filter({ hasText: "Add a hero section" }).click();
  await versions.filter({ hasText: "Current version" }).click();
  const result = page.getByTestId("compare-result");
  await expect(result.getByTestId("compare-change").filter({ hasText: "Removed" })).toHaveCount(1);
  await expect(result.getByTestId("compare-change")).toHaveCount(1);
  await expect(result).toContainText("Launch something people love");
  await page.screenshot({ path: "test-results/history/compare.png" });
  await page.getByRole("button", { name: "Done" }).click();

  // Restore: the old version comes back as a new revision; nothing older disappears.
  const countBefore = await versions.count();
  await page.getByRole("button", { name: "Restore this version" }).click();
  await expect(page.getByTestId("viewing-version")).toHaveCount(0);
  await expect(frame(page).locator("h1")).toHaveCount(1);
  await expect(versions.first()).toContainText("Current version");
  await expect(versions.nth(1)).toContainText("Restored the version from");
  // The pending edit (the deleted heading) was saved first, as its own revision.
  await expect(versions.filter({ hasText: "Deleted 1 layer" })).toHaveCount(1);
  await expect(versions.filter({ hasText: "Add a hero section" })).toHaveCount(1);
  expect(await versions.count()).toBe(countBefore + 2);
  await page.screenshot({ path: "test-results/history/restored.png" });

  // Undo takes the restore back (it was one ordinary transaction).
  await page.keyboard.press("Control+z");
  await expect(frame(page).locator("h1")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect(frame(page).locator("h1")).toHaveCount(1);

  // Another user can't see this history (T1).
  const listed = (await (
    await context.request.get(`/api/projects/${projectId}/revisions`)
  ).json()) as { revisions: { id: string }[] };
  const revisionId = listed.revisions.at(-1)?.id ?? "";
  expect(
    (
      await context.request.get(`/api/projects/${projectId}/revisions/${revisionId}/snapshot`)
    ).status(),
  ).toBe(200);
  const origin = new URL(page.url()).origin;
  const other = await browser.newContext({ baseURL: origin });
  await signInWithMock(await other.newPage(), unique("other"));
  expect((await other.request.get(`/api/projects/${projectId}/revisions`)).status()).toBe(404);
  expect(
    (
      await other.request.get(`/api/projects/${projectId}/revisions/${revisionId}/snapshot`)
    ).status(),
  ).toBe(404);
  await other.close();
});
