/**
 * P7-4: the Agent tab end to end, against the local mock model (ZEROCANVAS_AGENT_MOCK=1 in
 * workers/agent/.dev.vars): a turn changes the page through ProjectRoom and highlights what it
 * touches, Undo turn reverts it, selection chips reach the agent, skills reach its prompt, Stop
 * ends a running turn, and a request to publish is refused.
 */
import { expect, type Page, test } from "@playwright/test";
import { openNewProject } from "./helpers";

async function openAgent(page: Page) {
  await page.getByRole("tab", { name: "Agent" }).click();
  const box = page.getByRole("textbox", { name: "Message the agent" });
  await expect(box).toHaveAttribute("placeholder", "Describe a change…");
  return box;
}

async function say(page: Page, text: string) {
  const box = page.getByRole("textbox", { name: "Message the agent" });
  await box.fill(text);
  await box.press("Enter");
}

const frame = (page: Page) => page.locator('[data-zc-frame="desktop"]');

test("a turn edits the page live, and Undo turn reverts it", async ({ page, context }) => {
  await openNewProject(page, context, { name: "Agent site", templateId: "landing" });
  await openAgent(page);
  await say(page, "Add a hero section");
  await expect(page.getByTestId("agent-tool").filter({ hasText: "Added layers" })).toBeVisible();
  await expect(frame(page).getByText("Made by the agent")).toBeVisible();
  await expect(page.getByTestId("agent-reply").last()).toContainText("Done");
  await expect(page.getByText(/\d+ credits left/)).toBeVisible();
  await page.screenshot({ path: "test-results/agent/turn.png" });

  await page.getByRole("button", { name: "Undo turn" }).click();
  await expect(page.getByText("Undid the agent's last turn.")).toBeVisible();
  await expect(frame(page).getByText("Made by the agent")).toHaveCount(0);
});

test("the selection goes with the message", async ({ page, context }) => {
  await openNewProject(page, context, { name: "Agent select", templateId: "landing" });
  await openAgent(page);
  await page.getByRole("tab", { name: "Layers" }).click();
  await page
    .getByRole("treeitem", { name: "Hero", exact: true })
    .getByRole("button", { name: /^Hero \./ })
    .first()
    .click();
  await page.getByRole("tab", { name: "Agent" }).click();
  await expect(page.getByLabel("Selected layers the agent will see")).toContainText("Hero");
  await say(page, "make it blue");
  await expect(page.getByTestId("agent-tool").filter({ hasText: "Changed a layer" })).toBeVisible();
  const hero = page.locator('[data-zc-frame="desktop"] section').first();
  await expect(hero).toHaveCSS("background-color", "rgb(37, 99, 235)");
});

test("skills, Stop and refused tools", async ({ page, context }) => {
  await openNewProject(page, context, { name: "Agent skills", templateId: "blank" });
  await openAgent(page);
  await page.getByRole("button", { name: "Choose skills" }).click();
  await page.getByRole("checkbox", { name: /Landing page/ }).check();
  await page.getByRole("checkbox", { name: /SEO pass/ }).check();
  await page.screenshot({ path: "test-results/agent/skills-picker.png" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Turn off Landing page" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn off SEO pass" })).toBeVisible();
  await say(page, "which skills are active?");
  await expect(page.getByTestId("agent-reply").last()).toHaveText(
    "Active skills: Landing page, SEO pass.",
  );

  await say(page, "do something slow");
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText(/^Stopped\./)).toBeVisible();

  await say(page, "publish the site");
  await expect(
    page.getByTestId("agent-tool").filter({ hasText: "Tried “publish_site”" }),
  ).toBeVisible();
  await expect(page.getByTestId("agent-reply").last()).toContainText("I can't do that from here");
  await page.screenshot({ path: "test-results/agent/skills.png" });
});
