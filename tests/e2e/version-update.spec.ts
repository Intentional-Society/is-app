import { expect, type Page, test } from "./helpers/fixtures";
import { TIMEOUT_MS } from "./helpers/session";

// The update banner and the home page's auto-refresh
// (docs/strategy-deployment.md). Each test stubs /api/version as newer.

test.use({ user: "member" });

const STALE_ID = "e2e-stale-build";
// Older than any real changelog date, so it never reads as a "feature" on
// its own — lets the patch and urgent cases isolate their own tier.
const OLD_APP_VERSION = "2000-01-01";
const EPOCH = "1970-01-01T00:00:00.000Z";
// Earlier than any build of this test's code.
const BEFORE_ANY_BUILD = "2026-01-01T00:00:00.000Z";

type VersionPayload = { id: string; appVersion: string; urgentReleasedAt: string };

const stubVersion = (page: Page, payload: VersionPayload) =>
  page.route("**/api/version", (route) => route.fulfill({ json: payload }));

test("a feature update shows a dismissible banner on an in-app page", async ({ page }) => {
  // The build's age is unknown, so the clock brackets it: before any build
  // holds the banner, and hours past now clears the 2h hold.
  await page.clock.install({ time: BEFORE_ANY_BUILD });

  // A newer deploy that advanced the changelog → feature.
  await stubVersion(page, { id: STALE_ID, appVersion: "2999-12-31", urgentReleasedAt: EPOCH });

  const versionPolled = page.waitForResponse("**/api/version");
  await page.goto("/me");
  const banner = page.getByText("The app has new features for you");
  // toBeHidden would pass before the banner could render, so wait for the
  // mount check first.
  await versionPolled;
  await page.waitForTimeout(500);
  await expect(banner).toBeHidden();

  // Now + 3h clears the hold with an hour for clock skew. The hook polls on
  // focus.
  await page.clock.setSystemTime(Date.now() + 3 * 60 * 60 * 1000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));

  await expect(banner).toBeVisible({ timeout: TIMEOUT_MS });
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();

  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(banner).toBeHidden();
});

test("an urgent update shows a non-dismissible banner", async ({ page }) => {
  // An urgent marker dated after this build → urgent → non-dismissible.
  await stubVersion(page, { id: STALE_ID, appVersion: OLD_APP_VERSION, urgentReleasedAt: "2999-12-31T00:00:00.000Z" });

  await page.goto("/me");
  await expect(page.getByText("An urgent update to the app is ready")).toBeVisible({ timeout: TIMEOUT_MS });
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  // No dismiss control on the urgent tier.
  await expect(page.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
});

test("the home page auto-reloads a stale tab on arrival", async ({ page }) => {
  // A patch-level newer deploy: the banner would hold this 6h, but the home
  // safe-refresh reloads regardless of tier.
  await stubVersion(page, { id: STALE_ID, appVersion: OLD_APP_VERSION, urgentReleasedAt: EPOCH });

  await page.goto("/");
  // The stamp written before reloading proves the reload fired. A poll that
  // lands mid-reload loses its context and retries.
  await expect
    .poll(
      async () => {
        try {
          return await page.evaluate(() => window.sessionStorage.getItem("is-app:home-refreshed-at"));
        } catch {
          return null;
        }
      },
      { timeout: TIMEOUT_MS },
    )
    .not.toBeNull();
});
