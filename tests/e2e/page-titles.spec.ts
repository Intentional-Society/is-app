import { expect, test } from "./helpers/fixtures";

// Page titles (#425): the layout template, some static titles, the home
// page's bare default, and a generateMetadata title.
test.describe("page titles", () => {
  test("public pages carry distinct, prefixed titles", async ({ page }) => {
    await page.goto("/signin");
    await expect(page).toHaveTitle("IS Web: Sign in");

    await page.goto("/signup");
    await expect(page).toHaveTitle("IS Web: Sign up");

    await page.goto("/forgot-password");
    await expect(page).toHaveTitle("IS Web: Forgot password");
  });

  test.describe("signed in", () => {
    test.use({ user: "member" });

    test("authed pages carry distinct titles, including a dynamic generateMetadata title", async ({ page }) => {
      // Home keeps the bare brand: it sets no title, so it falls back to
      // the template default rather than getting the "IS Web: " prefix.
      await page.goto("/");
      await expect(page).toHaveTitle("Intentional Society Web App");

      await page.goto("/members");
      await expect(page).toHaveTitle("IS Web: Member directory");

      await page.goto("/intentions");
      await expect(page).toHaveTitle("IS Web: Current intentions");

      // The seeded members are hidden and 404, so this asserts the not-found
      // title, which still proves generateMetadata sets it.
      await page.goto("/members/no-such-member-page-titles-e2e");
      await expect(page).toHaveTitle("IS Web: Member not found");
    });
  });
});
