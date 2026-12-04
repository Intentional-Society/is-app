import type { Locator, Page } from "@playwright/test";

import type { E2EResetState, ResetResult } from "../../../src/server/test-reset";
import { ACCOUNTS, type Account, type AccountKey } from "./accounts";

// For page.waitForURL. suite.setup.ts warms every route first; don't raise
// this to cover a cold one.
export const TIMEOUT_MS = 12_000;

const passwordFor = (account: Account): string => {
  const value = process.env[account.passwordEnvVar];
  if (!value) {
    throw new Error(
      `e2e sign-in requires ${account.passwordEnvVar} — set it in .env.local for ` +
        `local runs and as a GH Actions secret for CI.`,
    );
  }
  return value;
};

// Types a secret without it reaching the report: Playwright titles a fill step
// `Fill "<value>"`, and CI uploads the report publicly. Sets the value as fill
// does (native setter, then input and change events) from inside the page.
// A trace would still record it, so every caller's file sets `trace: "off"`.
const fillSecret = async (field: Locator, secret: string): Promise<void> => {
  await field.evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setValue?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, secret);
};

// The real /signin form, once per account from the setup project, rather than
// setting cookies directly in a way that could drift from real sign-in.
export const signInThroughForm = async (page: Page, key: AccountKey): Promise<void> => {
  const account = ACCOUNTS[key];
  await page.goto("/signin");
  await page.getByLabel("Email").fill(account.email);
  // Signin form defaults to email-link mode; switch to password mode
  // before the seeded password field is rendered.
  await page.getByRole("button", { name: "Sign in with password instead" }).click();
  await fillSecret(page.getByLabel("Password", { exact: true }), passwordFor(account));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/signin"), {
    timeout: TIMEOUT_MS,
  });
};

// Deletes the account's invites and rewrites its profile to `state`. With no
// `account`, resets every seeded account.
export const resetAccounts = async (
  baseURL: string,
  options: { account?: AccountKey; state?: E2EResetState } = {},
): Promise<void> => {
  const token = process.env.CI_RESET_TOKEN;
  if (!token) {
    throw new Error(
      "CI_RESET_TOKEN is required to run the e2e suite. Set it in " +
        ".env.local (must match the Vercel preview env var of the same name).",
    );
  }
  const res = await fetch(`${baseURL}/api/_test/reset`, {
    method: "POST",
    headers: { "x-ci-reset-token": token, "content-type": "application/json" },
    body: JSON.stringify(options),
  });
  if (!res.ok) {
    throw new Error(`reset endpoint returned ${res.status}: ${await res.text().catch(() => "")}`);
  }

  // #149 tripwire: the row read back must be the row the reset wrote (its bio
  // and implied welcome step). A lost write or duplicate tuple fails here, not
  // later at a confusing redirect. A fresh account with no row yet is fine.
  const body = (await res.json()) as ResetResult;
  const anomalies = body.accounts.filter((a) => {
    if (a.rows.length > 1) return true;
    if (a.rows.length === 0) return a.state !== "fresh";
    const expectedStep = a.state === "fresh" ? "agreements" : null;
    return a.rows[0].bio !== a.expectedBio || a.welcomeStep !== expectedStep;
  });
  if (anomalies.length > 0) {
    const detail = anomalies
      .map(
        (a) =>
          `  ${a.email} (${a.id}) → wanted ${a.state}, welcomeStep=${a.welcomeStep}, ` +
          `${a.rows.length} row(s): ${JSON.stringify(a.rows)}`,
      )
      .join("\n");
    throw new Error(
      `reset endpoint: seeded profile not in the requested state after reset — see #149\n` +
        `updatedIds=${JSON.stringify(body.updatedIds)}\n${detail}`,
    );
  }
  const wanted = options.account ? [options.account] : (Object.keys(ACCOUNTS) as AccountKey[]);
  const missing = wanted.filter((key) => !body.accounts.some((a) => a.account === key));
  if (missing.length > 0) {
    throw new Error(
      `reset endpoint: no auth user for ${missing.map((key) => ACCOUNTS[key].email).join(", ")} — ` +
        `seed the e2e accounts (docs/doc-supabase.md).`,
    );
  }
};
