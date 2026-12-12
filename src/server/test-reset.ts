import { eq, inArray, sql } from "drizzle-orm";

import { type WelcomeStep, welcomeEntryStep } from "@/lib/welcomeEntryStep";

import { db } from "./db";
import { asObject, NOT_AN_OBJECT, type Parsed } from "./parse";
import { invites, profiles } from "./schema";
import { deleteWishesByAuthors } from "./wishes";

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

//   fresh     — an empty profile: `/` enters the welcome flow at step one.
//   onboarded — the welcome markers stamped and a minimal profile saved:
//               `/` renders the signed-in home page.
export type E2EResetState = "fresh" | "onboarded";

export type E2EResetRequest = { accounts: E2EAccountKey[]; state: E2EResetState };

// Reported back as `expectedBio`, so the e2e tripwire can tell this write from
// a stale bio.
const ONBOARDED_BIO = "Seeded by the e2e reset.";

const onboardedDisplayName = (key: E2EAccountKey): string => `E2E ${key[0].toUpperCase()}${key.slice(1)}`;

// No body resets every account to fresh.
export const parseResetRequest = (body: unknown): Parsed<E2EResetRequest> => {
  if (body === undefined || body === null) return { accounts: E2E_ACCOUNT_KEYS, state: "fresh" };
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const { account, state } = obj;

  if (account !== undefined && !E2E_ACCOUNT_KEYS.includes(account as E2EAccountKey)) {
    return { error: `account must be one of: ${E2E_ACCOUNT_KEYS.join(", ")}` };
  }
  if (state !== undefined && state !== "fresh" && state !== "onboarded") {
    return { error: "state must be one of: fresh, onboarded" };
  }
  return {
    accounts: account === undefined ? E2E_ACCOUNT_KEYS : [account as E2EAccountKey],
    state: (state as E2EResetState | undefined) ?? "fresh",
  };
};

// One physical `profiles` row right after the reset. ctid/xmin pin the tuple and
// its writing txid; the rest describe the connection the read ran on. When the
// e2e tripwire fires (#149's write-loss shape), these tell a stale read from a
// duplicate tuple, a replica, or a search_path mismatch.
export type ResetReadBackRow = {
  ctid: string;
  xmin: string;
  bio: string | null;
  lastSignedAgreements: string | null;
  lastUpdatedProfile: string | null;
  lastReviewedPrograms: string | null;
  updatedAt: string | null;
  inRecovery: boolean;
  searchPath: string;
  serverAddr: string | null;
  backendPid: number;
};

export type ResetAccountResult = {
  account: E2EAccountKey;
  id: string;
  email: string;
  // What this reset wrote for the account.
  state: E2EResetState;
  expectedBio: string | null;
  // The first unfinished welcome step on the row read back; null when done or
  // when there is no row.
  welcomeStep: WelcomeStep | null;
  // Empty if the account never signed in on this database; more than one means
  // duplicate tuples.
  rows: ResetReadBackRow[];
};

// Read by the e2e tripwire in tests/e2e/helpers/session.ts.
export type ResetResult = {
  reset: number;
  // One per row the UPDATEs touched, so a duplicate shows as a repeat.
  updatedIds: string[];
  accounts: ResetAccountResult[];
};

// Deletes the accounts' invites and wishes and rewrites their profiles, keeping isAdmin and
// forcing hidden so a test account never shows to members. auth.users is left
// alone, so the next run can sign in. Each profile is then read back for the
// e2e tripwire.
export const resetE2EUsers = async (
  request: E2EResetRequest = { accounts: E2E_ACCOUNT_KEYS, state: "fresh" },
): Promise<ResetResult> => {
  const emailToKey = new Map<string, E2EAccountKey>(request.accounts.map((key) => [E2E_ACCOUNTS[key], key]));
  const users = (await db.execute(
    sql`SELECT id, email FROM auth.users WHERE email IN ${[...emailToKey.keys()]}`,
  )) as unknown as { id: string; email: string }[];
  if (users.length === 0) return { reset: 0, updatedIds: [], accounts: [] };
  const targets = users.map((u) => ({ id: u.id, email: u.email, key: emailToKey.get(u.email) as E2EAccountKey }));
  const targetIds = users.map((u) => u.id);

  // Autocommit statements, not db.transaction: the reset needn't be atomic,
  // and a transaction over the pooler was seen here silently dropping its
  // writes (#149; supabase/supabase#43753). They touch different rows, so they
  // run concurrently.
  const wipe = {
    displayName: null,
    slug: null,
    bio: null,
    lastSignedAgreements: null,
    lastUpdatedProfile: null,
    lastReviewedPrograms: null,
    keywords: sql`'{}'::text[]`,
    location: null,
    supplementaryInfo: null,
    referredBy: null,
    referredByLegacy: null,
    referredByInvite: null,
    avatarPath: null,
    emergencyContact: null,
    lastUpdatedWeb: null,
    currentIntention: null,
    intentionUpdatedAt: null,
    deactivatedAt: null,
    hidden: true,
  };
  // First, unlink any profile that signed up with one of these accounts'
  // invites, or the RESTRICT key refuses the invite delete below.
  await db
    .update(profiles)
    .set({ referredByInvite: null })
    .where(
      inArray(
        profiles.referredByInvite,
        db.select({ id: invites.id }).from(invites).where(inArray(invites.createdBy, targetIds)),
      ),
    );
  const [, , updates] = await Promise.all([
    db.delete(invites).where(inArray(invites.createdBy, targetIds)),
    deleteWishesByAuthors(targetIds),
    Promise.all(
      targets.map((t) =>
        db
          .update(profiles)
          .set(
            request.state === "onboarded"
              ? {
                  ...wipe,
                  displayName: onboardedDisplayName(t.key),
                  // Per account, so parallel resets never contend.
                  slug: `e2e-${t.key}`,
                  bio: ONBOARDED_BIO,
                  lastSignedAgreements: sql`now()`,
                  lastUpdatedProfile: sql`now()`,
                  lastReviewedPrograms: sql`now()`,
                }
              : wipe,
          )
          .where(eq(profiles.id, t.id))
          .returning({ id: profiles.id }),
      ),
    ),
  ]);
  const updatedIds = updates.flat().map((r) => r.id);

  // Post-commit, on a fresh pooled connection. No LIMIT, so duplicate tuples
  // show as extra rows.
  const accounts = await Promise.all(
    targets.map(async ({ id, email, key }): Promise<ResetAccountResult> => {
      const rows = (await db.execute(sql`
        SELECT
          ctid::text AS ctid,
          xmin::text AS xmin,
          bio,
          last_signed_agreements::text AS "lastSignedAgreements",
          last_updated_profile::text AS "lastUpdatedProfile",
          last_reviewed_programs::text AS "lastReviewedPrograms",
          updated_at::text AS "updatedAt",
          pg_is_in_recovery() AS "inRecovery",
          current_setting('search_path') AS "searchPath",
          inet_server_addr()::text AS "serverAddr",
          pg_backend_pid() AS "backendPid"
        FROM profiles
        WHERE id = ${id}::uuid
      `)) as unknown as ResetReadBackRow[];
      return {
        account: key,
        id,
        email,
        state: request.state,
        expectedBio: request.state === "onboarded" ? ONBOARDED_BIO : null,
        welcomeStep: welcomeEntryStep(rows[0] ?? null),
        rows: [...rows],
      };
    }),
  );

  return { reset: users.length, updatedIds, accounts };
};
