import type { User } from "@supabase/supabase-js";

// The long-lived e2e accounts, seeded by hand in prod (docs/doc-supabase.md)
// and by scripts/seed-e2e-users.mjs locally. Signing in with a password keeps
// the service-role key out of CI. The reset endpoint accepts no other target.
export const E2E_ACCOUNTS = {
  regular: "e2e-regular@testfake.local",
  admin: "e2e-admin@testfake.local",
} as const;

export type E2EAccountKey = keyof typeof E2E_ACCOUNTS;

export const E2E_ACCOUNT_KEYS = Object.keys(E2E_ACCOUNTS) as E2EAccountKey[];

export const E2E_EMAILS: readonly string[] = Object.values(E2E_ACCOUNTS);

// Keyed on the `e2e_account` app_metadata flag, which only the service role
// can write. A password holder can move the account off its testfake.local
// email ("Confirm email" is off), so the email match only covers accounts not
// yet flagged.
export const isE2EAccount = (user: User): boolean =>
  user.app_metadata?.e2e_account === true || E2E_EMAILS.includes(user.email ?? "");
