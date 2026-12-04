import { expect, test } from "./helpers/fixtures";

// Intercepts Supabase's auth endpoints to check which method the form uses,
// password or magic link.

const SUPABASE_AUTH = "**/auth/v1/**";

test("password provided → signInWithPassword is called", async ({ page }) => {
  let sawPasswordCall = false;
  let sawOtpCall = false;

  await page.route(SUPABASE_AUTH, async (route) => {
    const url = route.request().url();
    if (url.includes("/token") && url.includes("grant_type=password")) {
      sawPasswordCall = true;
      // Return a plausible-looking error so the form stops on the
      // password branch and does not proceed to a real sign-in.
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          error: "invalid_grant",
          error_description: "Invalid login credentials",
        }),
      });
      return;
    }
    if (url.includes("/otp")) {
      sawOtpCall = true;
    }
    await route.fulfill({ status: 200, body: "{}" });
  });

  await page.goto("/signin");
  await page.getByLabel("Email").fill("member@example.test");
  await page.getByRole("button", { name: "Sign in with password instead" }).click();
  await page.getByLabel("Password", { exact: true }).fill("hunter2");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  // Next.js renders a hidden route-announcer with role="alert" too, so
  // we target our error message by text rather than by role.
  await expect(page.getByText("Invalid login credentials")).toBeVisible();
  expect(sawPasswordCall).toBe(true);
  expect(sawOtpCall).toBe(false);
});

test("password blank → signInWithOtp is called", async ({ page }) => {
  let sawPasswordCall = false;
  let sawOtpCall = false;

  await page.route(SUPABASE_AUTH, async (route) => {
    const url = route.request().url();
    if (url.includes("/token") && url.includes("grant_type=password")) {
      sawPasswordCall = true;
    }
    if (url.includes("/otp")) {
      sawOtpCall = true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: {}, error: null }),
      });
      return;
    }
    await route.fulfill({ status: 200, body: "{}" });
  });

  await page.goto("/signin");
  await page.getByLabel("Email").fill("member@example.test");
  // Leave password blank intentionally.
  await page.getByRole("button", { name: "Send sign-in link" }).click();

  await expect(page.getByText("Check member@example.test for a sign-in link.")).toBeVisible();
  expect(sawOtpCall).toBe(true);
  expect(sawPasswordCall).toBe(false);
});

test("unknown email on magic-link surfaces the otp_disabled error", async ({ page }) => {
  // The 422 for an unknown email is shown as is; hiding it wouldn't stop
  // enumeration, only hurt typos.
  await page.route(SUPABASE_AUTH, async (route) => {
    const url = route.request().url();
    if (url.includes("/otp")) {
      // Matches what GoTrue actually returns for unknown emails when
      // shouldCreateUser=false — verified against the local stack.
      await route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({
          code: 422,
          error_code: "otp_disabled",
          msg: "Signups not allowed for otp",
        }),
      });
      return;
    }
    await route.fulfill({ status: 200, body: "{}" });
  });

  await page.goto("/signin");
  await page.getByLabel("Email").fill("stranger@example.test");
  await page.getByRole("button", { name: "Send sign-in link" }).click();

  await expect(page.getByText(/No account found for that email/)).toBeVisible();
});
