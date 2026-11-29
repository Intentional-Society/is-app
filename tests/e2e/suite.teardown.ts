import { expect, test as teardown } from "@playwright/test";

import { sessionAccounts, storageStatePath } from "./helpers/accounts";
import { resetAccounts, TIMEOUT_MS } from "./helpers/session";

// Runs after every spec. Sign-out ends all of an account's sessions, so it must
// run last. It kills the session tokens saved under playwright/.auth, and its
// reset deletes the invites whose codes the public report shows.

for (const key of sessionAccounts()) {
  teardown(`sign-out ends every ${key} session`, async ({ browser, baseURL }) => {
    if (!baseURL) throw new Error("suite.teardown.ts: baseURL is not configured");
    // A mid-onboarding member is redirected to /welcome, which renders
    // no menu; onboard the account so the menu is reachable from /.
    await resetAccounts(baseURL, { account: key, state: "onboarded" });

    const context = await browser.newContext({ storageState: storageStatePath(key) });
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL((url) => url.pathname === "/signin", { timeout: TIMEOUT_MS });

    // Confirm the session really is gone.
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await context.close();

    // A second browser with the saved cookies is out too: the server ended it.
    const other = await browser.newContext({ storageState: storageStatePath(key) });
    const otherPage = await other.newPage();
    await otherPage.goto("/");
    await expect(otherPage.getByRole("button", { name: "Sign in" })).toBeVisible();
    await other.close();
  });
}
