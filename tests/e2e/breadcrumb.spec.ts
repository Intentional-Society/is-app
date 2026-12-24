import { expect, test } from "./helpers/fixtures";
import { TIMEOUT_MS } from "./helpers/session";

// The breadcrumb (#274) follows the in-app referrer, else the page's default.
// version-update.spec.ts covers the referrer.
test.use({ user: "member" });

test("a direct landing on /me falls back to '← Home'", async ({ page }) => {
  // The page's first navigation, so /me is the member's only in-app
  // entry — a deep link from outside the app.
  await page.goto("/me");
  await page.waitForURL((u) => u.pathname === "/me", { timeout: TIMEOUT_MS });

  const back = page.getByRole("link", { name: "← Home", exact: true });
  await expect(back).toHaveAttribute("href", "/");
});
