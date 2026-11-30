import { expect, type Page, test } from "./helpers/fixtures";

// A shallow smoke test: /admin and /admin/programs load without console errors
// or uncaught exceptions. Behaviour is covered in admin-programs.test.ts.
// Needs e2e-admin to have is_admin = true in the target database
// (docs/doc-supabase.md).

test.use({ user: "admin" });

// React 19.2's dev build can throw "...cannot have a negative time stamp" from
// its performance.measure() instrumentation (names start with U+200B) after a
// client navigation. Local dev only; production builds strip it
// (vercel/next.js#86060, #378).
function isReactDevPerfTrackNoise(message: string): boolean {
  return /Failed to execute 'measure' on 'Performance':.*cannot have a negative time stamp/.test(message);
}

// Records console errors and uncaught page exceptions from the moment it
// is attached.
function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !isReactDevPerfTrackNoise(msg.text())) {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  page.on("pageerror", (err) => {
    if (!isReactDevPerfTrackNoise(err.message)) {
      errors.push(`pageerror: ${err.message}`);
    }
  });
  return errors;
}

test("admin can open the /admin hub without console errors", async ({ page }) => {
  const errors = collectPageErrors(page);

  const response = await page.goto("/admin");
  // /admin calls notFound() for non-admins, so a 404 here means the
  // seeded admin user has lost (or never had) its is_admin flag.
  expect(response?.status(), "/admin returned 404 — is e2e-admin still flagged is_admin?").toBe(200);

  await expect(page.getByRole("heading", { name: "Admin", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Manage programs" })).toBeVisible();
  // Once every "Loading…" is gone, any client error has landed. toHaveCount(0),
  // since toBeHidden breaks strict mode with several sections loading.
  await expect(page.getByText("Loading…")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("admin can open the /admin/programs page without console errors", async ({ page }) => {
  const errors = collectPageErrors(page);

  const response = await page.goto("/admin/programs");
  expect(response?.status(), "/admin/programs returned 404 — is e2e-admin still flagged is_admin?").toBe(200);

  await expect(page.getByRole("heading", { name: "Programs", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create program" })).toBeVisible();
  await expect(page.getByText("Loading…")).toBeHidden();
  expect(errors).toEqual([]);
});
