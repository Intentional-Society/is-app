import { expect, test } from "./helpers/fixtures";
import { TIMEOUT_MS } from "./helpers/session";

// The multi-step welcome flow (#166): a fresh user is routed through
// agreements → profile → programs, then handed off to /myweb. It
// needs an account with no welcome markers, which the `new-member` reset gives
// it — on a CI retry too.

test.use({ user: "new-member" });

test("fresh user completes the welcome flow end to end", async ({ page }) => {
  // A member with no welcome markers is sent from the home page into
  // the flow.
  await page.goto("/");

  // Step 1 — agreements.
  await page.waitForURL((u) => u.pathname === "/welcome/agreements", { timeout: TIMEOUT_MS });
  await expect(page.getByRole("heading", { name: "Welcome" })).toBeVisible();
  await page.getByRole("button", { name: "I agree" }).click();

  // Step 2 — profile. The /welcome steps render no header chrome (home
  // icon, menu) — the guided sequence keeps members moving forward (#399).
  await page.waitForURL((u) => u.pathname === "/welcome/profile", { timeout: TIMEOUT_MS });
  await expect(page.locator("[data-tour='home-icon']")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open menu" })).toHaveCount(0);
  await page.getByLabel("Display name").fill("Welcome Tester");
  await page.getByLabel("Bio").fill("Loves writing, hikes, long coffees.");
  await page.getByLabel("Keywords (comma-separated)").fill("writing, coffee, hiking");
  await page.getByLabel("Location").fill("Lisbon");
  await page.getByRole("button", { name: "Save" }).click();

  // Saving opens the Settings tab and its tour (#399); the welcome variant has
  // no deactivate.
  await expect(page.getByText("Profile saved!")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Theme" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Deactivate account" })).toBeHidden();
  await page.getByRole("button", { name: "Got it" }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  // Step 3 — programs.
  await page.waitForURL((u) => u.pathname === "/welcome/programs", { timeout: TIMEOUT_MS });
  await page.getByRole("button", { name: "Done", exact: true }).click();

  // Onboarding complete — the flow hands off to /myweb, where the home
  // icon is back.
  await page.waitForURL((u) => u.pathname === "/myweb", { timeout: TIMEOUT_MS });
  await expect(page.getByRole("heading", { name: "My web" })).toBeVisible();
  await expect(page.locator("[data-tour='home-icon']")).toBeVisible();
});
