import { expect, test } from "@playwright/test";
import { ownClientIp, signInWithMock, unique } from "./helpers";

// Usage meters and top-ups against the local mock Polar (ZEROCANVAS_BILLING_MOCK=1).
const shots = process.env.ZEROCANVAS_SCREENSHOTS;
const ORIGIN = new URL(process.env.ZEROCANVAS_E2E_BASE_URL ?? "http://localhost:3000").origin;

test.beforeEach(async ({ context, page }) => {
  await ownClientIp(context);
  await signInWithMock(page, unique("usage"));
});

test("meters warn at 80% and 100%, and a Pro top-up raises the month's allowance", async ({
  page,
  context,
}) => {
  const use = (count: number) =>
    context.request.post("/api/dev/usage", {
      data: { metric: "agent_credits", count },
      headers: { origin: ORIGIN },
    });

  await page.goto("/settings/usage");
  await expect(page.getByTestId("meter-agent-credits")).toContainText("0 of 30");
  await expect(page.getByTestId("meter-mcp-calls")).toContainText("0 of 500");
  await expect(page.getByTestId("topups-note")).toContainText("for Pro workspaces");
  await page.goto("/dashboard");
  await expect(page.getByTestId("usage-warning")).toHaveCount(0);

  // 24 of 30 is 80%.
  expect((await use(24)).ok()).toBe(true);
  await page.reload();
  await expect(page.getByTestId("usage-warning")).toHaveAttribute("data-level", "warn");
  await expect(page.getByTestId("usage-warning")).toContainText("over 80%");
  if (shots) await page.screenshot({ path: `${shots}/usage-warning-80.png` });

  expect((await use(6)).ok()).toBe(true);
  await page.reload();
  await expect(page.getByTestId("usage-warning")).toHaveAttribute("data-level", "full");
  await expect(page.getByTestId("usage-warning")).toContainText("used all");
  await page.getByRole("link", { name: "See usage" }).click();
  await expect(page.getByTestId("meter-agent-credits")).toHaveAttribute("data-level", "full");
  if (shots) await page.screenshot({ path: `${shots}/usage-full.png`, fullPage: true });

  // Upgrade through the mock: Pro's 1,500 credits clear the warning.
  const paid = await context.request.post("/api/dev/billing", {
    data: { action: "pay", product: "pro-monthly" },
    headers: { origin: ORIGIN },
  });
  expect((await paid.json()).delivered).toBe(202);
  await page.reload();
  await expect(page.getByTestId("meter-agent-credits")).toContainText("30 of 1,500");

  // Buy a pack: checkout → pay → back, and the allowance arrives with the paid-order webhook.
  await page.getByRole("button", { name: "Buy for $10" }).click();
  await expect(page.getByRole("heading", { name: /500 agent credits/ })).toBeVisible();
  await page.getByRole("button", { name: "Pay with test card" }).click();
  await expect(page).toHaveURL(/\/settings\/usage\?topup=/);
  await expect(page.getByRole("status")).toHaveText("Top-up added.");
  await expect(page.getByTestId("meter-agent-credits")).toContainText("30 of 2,000");
  await expect(page.getByTestId("meter-agent-credits")).toContainText("Includes 500 from top-ups");
  if (shots) await page.screenshot({ path: `${shots}/usage-pro-topup.png`, fullPage: true });

  // A top-up can't be bought on Free, even straight through the API.
  await context.request.post("/api/dev/billing", {
    data: { action: "revoke" },
    headers: { origin: ORIGIN },
  });
  const refused = await context.request.post("/api/billing/topup", {
    data: { pack: "topup-mcp" },
    headers: { origin: ORIGIN },
  });
  expect(refused.status()).toBe(403);
});
