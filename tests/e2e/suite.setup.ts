import { type Browser, type BrowserContext, type Page, test as setup } from "@playwright/test";

import { ACCOUNTS, type AccountKey, sessionAccounts, storageStatePath, workerAccounts } from "./helpers/accounts";
import { resetAccounts, signInThroughForm } from "./helpers/session";

// Runs before any spec: resets the seeded accounts, warms the server, and
// signs each account in through the real form, saving its browser state for
// the specs (helpers/fixtures.ts). suite.teardown.ts signs them out.

// The sign-in below types the seeded passwords, and a trace records
// every call's arguments and every request body.
setup.use({ trace: "off" });

// Public routes whose first hit pays compile (local `next dev`) or
// function spin-up (CI Vercel) cost.
const WARMUP_PUBLIC_ROUTES = ["/signin", "/", "/signup", "/forgot-password", "/auth/reset-password"];

// An unwarmed route pays its cold start inside a spec's 12s waitForURL, as the
// welcome flow's agreements → profile hop did (#437).
const WARMUP_MEMBER_ROUTES = [
  "/",
  "/welcome",
  "/welcome/agreements",
  "/welcome/profile",
  "/welcome/programs",
  "/me",
  "/myweb",
  "/invites",
  "/about",
  "/members",
  "/intentions",
  "/wishes",
];
const WARMUP_ADMIN_ROUTES = ["/admin", "/admin/programs"];

// Per attempt. A cold function on a degraded CI network can exceed 30s (#368);
// the retry is short, so a dead one fails fast. `domcontentloaded` marks the
// route compiled and parsed, which is the cost being paid forward.
const WARMUP_FIRST_NAV_TIMEOUT_MS = 30_000;
const WARMUP_RETRY_NAV_TIMEOUT_MS = 8_000;
const WARMUP_ATTEMPTS = 2;

// Ceilings on the public, sign-in and signed-in phases, which bound a mid-run
// brownout. A spent phase fails loudly; CI's `retries: 2` reruns the setup.
const WARMUP_ROUTES_BUDGET_MS = 75_000;
const WARMUP_SIGN_IN_BUDGET_MS = 25_000;
const WARMUP_AUTHED_BUDGET_MS = 45_000;

// Above the three budgets plus waitForURL slack, so the named errors below fire
// before Playwright's opaque "Test timeout exceeded".
const WARMUP_TEST_TIMEOUT_MS = 165_000;

// One short retry, within the attempt windows and the phase deadline; then a
// named error fails the setup project.
const warmRoute = async (page: Page, path: string, deadlineMs: number): Promise<void> => {
  let lastError: unknown;
  for (let attempt = 1; attempt <= WARMUP_ATTEMPTS; attempt++) {
    const remaining = deadlineMs - Date.now();
    if (remaining <= 0) {
      throw new Error(`warm-up: routes budget spent before ${path} could warm`);
    }
    const perAttempt = attempt === 1 ? WARMUP_FIRST_NAV_TIMEOUT_MS : WARMUP_RETRY_NAV_TIMEOUT_MS;
    try {
      await page.goto(path, { waitUntil: "domcontentloaded", timeout: Math.min(perAttempt, remaining) });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  const reason = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`warm-up: ${path} did not respond after ${WARMUP_ATTEMPTS} attempts: ${reason}`);
};

// Warms a set of routes side by side, each in its own tab of `context`,
// under one shared budget.
const warmRoutes = async (context: BrowserContext, paths: string[], budgetMs: number): Promise<void> => {
  const deadline = Date.now() + budgetMs;
  await Promise.all(
    paths.map(async (path) => {
      const page = await context.newPage();
      try {
        await warmRoute(page, path, deadline);
      } finally {
        await page.close();
      }
    }),
  );
};

// Retries as the routes do. Playwright's navigation and action timeouts default
// to 0 (the whole test budget), so they're capped to the sign-in budget, or one
// hung goto would trip the opaque test timeout.
const signIn = async (browser: Browser, key: AccountKey, deadlineMs: number): Promise<BrowserContext> => {
  let lastError: unknown;
  for (let attempt = 1; attempt <= WARMUP_ATTEMPTS; attempt++) {
    const remaining = deadlineMs - Date.now();
    if (remaining <= 0) {
      break;
    }
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(remaining);
    page.setDefaultTimeout(remaining);
    try {
      await signInThroughForm(page, key);
      await context.storageState({ path: storageStatePath(key) });
      await page.close();
      return context;
    } catch (error) {
      lastError = error;
      await context.close();
    }
  }
  const reason = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(
    `warm-up: sign-in as ${ACCOUNTS[key].email} did not complete after ${WARMUP_ATTEMPTS} attempts: ${reason}`,
  );
};

// Cold starts are paid here, untimed, so TIMEOUT_MS can stay at 12s. After the
// reset every step is a GET, so the accounts stay fresh.
//
// A warm-up that can't complete fails loudly ("warm-up: X did not respond")
// rather than as a confusing first-test flake (#368, #437).
setup("reset the accounts, warm up the page-serving path and sign in", async ({ browser, baseURL }) => {
  setup.setTimeout(WARMUP_TEST_TIMEOUT_MS);
  if (!baseURL) {
    throw new Error("suite.setup.ts: baseURL is not configured");
  }

  // Phase 1: the reset and the public routes, side by side.
  const anonymous = await browser.newContext();
  await Promise.all([resetAccounts(baseURL), warmRoutes(anonymous, WARMUP_PUBLIC_ROUTES, WARMUP_ROUTES_BUDGET_MS)]);
  await anonymous.close();

  // Phase 2 — one real sign-in per account, saved for the specs.
  const signInDeadline = Date.now() + WARMUP_SIGN_IN_BUDGET_MS;
  const contexts = await Promise.all(
    sessionAccounts().map(async (key) => [key, await signIn(browser, key, signInDeadline)] as const),
  );
  const sessions = new Map(contexts);

  // Phase 3: signed-in routes, compiling the modules in-app navigation reuses.
  // The reset already warmed the API's catch-all.
  const member = sessions.get(workerAccounts()[0]) as BrowserContext;
  const admin = sessions.get("admin") as BrowserContext;
  await Promise.all([
    warmRoutes(member, WARMUP_MEMBER_ROUTES, WARMUP_AUTHED_BUDGET_MS),
    warmRoutes(admin, WARMUP_ADMIN_ROUTES, WARMUP_AUTHED_BUDGET_MS),
  ]);

  await Promise.all([...sessions.values()].map((context) => context.close()));
});
