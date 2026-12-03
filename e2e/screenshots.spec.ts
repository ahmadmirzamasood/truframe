// Not part of the suite: run with ZEROCANVAS_SCREENSHOTS=<dir> to save PR screenshots.
import { expect, test } from "@playwright/test";
import { openDialog, openNewProject, ownClientIp, signInWithMock, unique } from "./helpers";

const dir = process.env.ZEROCANVAS_SCREENSHOTS;
test.skip(!dir, "set ZEROCANVAS_SCREENSHOTS to a folder to capture screenshots");

test("capture auth and dashboard screens", async ({ page, context }) => {
  await ownClientIp(context);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/sign-in");
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(/.+/);
  await page.screenshot({ path: `${dir}/sign-in.png` });
  await page.goto("/sign-up");
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(/.+/);
  await page.screenshot({ path: `${dir}/sign-up.png` });

  await signInWithMock(page, unique("shots"));
  for (const [name, framework, template] of [
    ["Studio portfolio", "Astro", "Portfolio"],
    ["Pricing site", "Next.js", "SaaS"],
  ]) {
    const dialog = await openDialog(page, "New project", "New project");
    await dialog.getByLabel("Name").fill(name);
    await dialog.getByRole("radio", { name: framework }).check();
    await dialog.getByRole("radio", { name: template }).check();
    await dialog.getByRole("button", { name: "Create project" }).click();
    await expect(dialog).toBeHidden();
  }
  const list = page.getByRole("list", { name: "Projects" });
  await list
    .getByRole("listitem", { name: "Pricing site" })
    .getByRole("button", { name: "Duplicate" })
    .click();
  const copy = list.getByRole("listitem", { name: "Pricing site copy" });
  await copy.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("list", { name: "Recently deleted" })).toBeVisible();
  await page.screenshot({ path: `${dir}/dashboard.png` });

  const dialog = await openDialog(page, "New project", "New project");
  await dialog.getByRole("radio", { name: "Landing page" }).check();
  await page.screenshot({ path: `${dir}/new-project-dialog.png` });

  await page.keyboard.press("Escape");
  await list
    .getByRole("listitem", { name: "Pricing site" })
    .getByRole("link", { name: "Open" })
    .click();
  await expect(page.getByTestId("sync-status")).toHaveText("Online");
  await expect(page.getByRole("tree", { name: "Desktop layers" })).toBeVisible();
  await page.screenshot({ path: `${dir}/editor.png` });
});

test("capture the editor", async ({ page, context }) => {
  await ownClientIp(context);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInWithMock(page, unique("shots-editor"));
  const res = await context.request.post("/api/projects", {
    data: { name: "Landing", framework: "nextjs", templateId: "landing" },
    headers: { origin: new URL(page.url()).origin },
  });
  const { project } = (await res.json()) as { project: { id: string } };
  await page.goto(`/p/${project.id}`);
  await expect(page.getByTestId("sync-status")).toHaveText("Online");
  await page.screenshot({ path: `${dir}/editor-shell.png` });
});

test("capture breakpoint settings", async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openNewProject(page, context, { name: "Landing", templateId: "landing" });
  await page.getByRole("button", { name: "Breakpoint settings" }).click();
  const input = page.getByLabel("Tablet", { exact: true });
  await input.fill("1300");
  await input.press("Enter");
  await page.screenshot({ path: `${dir}/breakpoint-settings.png` });
});

test("capture selection and measurements", async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openNewProject(page, context, { name: "Landing", templateId: "landing" });
  const heading = page.locator('[data-frame="desktop"] main section h1');
  const h = await heading.boundingBox();
  if (!h) throw new Error("no heading");
  await page.mouse.dblclick(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.move(h.x + 5, h.y + 5);
  await page.keyboard.down("Alt");
  await page.mouse.move(h.x + 6, h.y + 6);
  await expect(page.getByTestId("measure-label").first()).toBeVisible();
  await page.screenshot({ path: `${dir}/selection.png` });
  await page.keyboard.up("Alt");
});

test("capture the inspector", async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await openNewProject(page, context, { name: "Landing", templateId: "landing" });
  await page.screenshot({ path: `${dir}/inspector-page.png` });
  const heading = page.locator('[data-frame="desktop"] main section h1');
  const h = await heading.boundingBox();
  if (!h) throw new Error("no heading");
  await page.keyboard.down("Control");
  await page.mouse.click(h.x + h.width / 2, h.y + h.height / 2);
  await page.keyboard.up("Control");
  await page
    .getByRole("group", { name: "Breakpoints" })
    .getByRole("button", { name: /Mobile/ })
    .click();
  await page.screenshot({ path: `${dir}/inspector-text.png` });
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: /^Mobile/ })
    .first()
    .click();
  await page.screenshot({ path: `${dir}/inspector-section.png` });
});

test("capture the pages panel", async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openNewProject(page, context, { name: "Site", templateId: "saas" });
  await page
    .getByRole("tablist", { name: "Left panel tabs" })
    .getByRole("tab", { name: "Pages" })
    .click();
  await page.getByTestId("pages-panel").getByRole("button", { name: "New folder" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Blog");
  await page.getByRole("dialog").getByRole("button", { name: "Create folder" }).click();
  await page.getByRole("treeitem", { name: "Pricing" }).hover();
  await page.screenshot({ path: `${dir}/pages-panel.png` });
});

test("capture commands", async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openNewProject(page, context, { name: "Landing", templateId: "landing" });
  await page.keyboard.press("Control+k");
  await page.keyboard.type("in");
  await page.screenshot({ path: `${dir}/command-palette.png` });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.keyboard.press("Shift+Slash");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.screenshot({ path: `${dir}/shortcut-sheet.png` });
});
