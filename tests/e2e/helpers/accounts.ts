import path from "node:path";

// Types only, erased before the suite runs (CI doesn't install the server's
// packages), so `tsc` fails if the two account lists differ.
import type { E2E_ACCOUNTS, E2EAccountKey } from "../../../src/server/e2e-accounts";

// Seeded locally by scripts/seed-e2e-users.mjs (via `npm run dev:db`), and by
// hand in prod, which CI's previews share (docs/doc-supabase.md).
export type AccountKey = E2EAccountKey;

type AccountOf<K extends AccountKey> = {
  key: K;
  email: (typeof E2E_ACCOUNTS)[K];
  // Env var holding the account's password: .env.local for local runs,
  // a GitHub Actions secret in CI.
  passwordEnvVar: string;
};

export type Account = { [K in AccountKey]: AccountOf<K> }[AccountKey];

export const ACCOUNTS: { [K in AccountKey]: AccountOf<K> } = {
  regular: { key: "regular", email: "e2e-regular@testfake.local", passwordEnvVar: "E2E_REGULAR_PASSWORD" },
  admin: { key: "admin", email: "e2e-admin@testfake.local", passwordEnvVar: "E2E_ADMIN_PASSWORD" },
};

// One account per worker, so tests never share one; its length sets
// `workers`. e2e-admin counts as an ordinary member here (isE2EAccount caps
// its admin powers). E2E_WORKER_ACCOUNTS overrides the list. A function,
// because playwright.config.ts imports this before its dotenv call runs.
export const workerAccounts = (): readonly AccountKey[] => {
  const value = process.env.E2E_WORKER_ACCOUNTS;
  if (!value) return ["regular", "admin"];
  const keys = value
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  for (const key of keys) {
    if (!(key in ACCOUNTS)) {
      throw new Error(`E2E_WORKER_ACCOUNTS: unknown account "${key}" (known: ${Object.keys(ACCOUNTS).join(", ")})`);
    }
  }
  if (keys.length === 0 || new Set(keys).size !== keys.length) {
    throw new Error("E2E_WORKER_ACCOUNTS must list each account once, and at least one");
  }
  return keys as AccountKey[];
};

// Every account the run signs in as: the worker accounts, plus admin for
// the admin-page specs when it isn't already one of them.
export const sessionAccounts = (): readonly AccountKey[] => {
  const workers = workerAccounts();
  return workers.includes("admin") ? workers : [...workers, "admin"];
};

// Live session tokens until teardown, so gitignored and outside
// playwright-report/, the only directory CI uploads.
const AUTH_DIR = path.join("playwright", ".auth");

export const storageStatePath = (key: AccountKey): string => path.join(AUTH_DIR, `${key}.json`);
