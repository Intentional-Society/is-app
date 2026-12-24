import { randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { eq, inArray, or, sql } from "drizzle-orm";
import postgres from "postgres";
import { vi } from "vitest";

import { db } from "@/server/db";
import { createInvite } from "@/server/invites";
import { events, invites, profiles, programs } from "@/server/schema";

// Fixtures shared by the server test files. A file that authenticates still
// declares its own vi.mock("@supabase/ssr", …) — vitest hoists that call per
// file, so it can't move here — but everything below lives once.

export const fakeUser = (id: string, overrides: Partial<User> = {}): User =>
  ({
    id,
    email: `${id}@testfake.local`,
    user_metadata: {},
    app_metadata: {},
    aud: "authenticated",
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  }) as User;

// Points the mocked Supabase server client at a user (an id or a full User),
// or at no session, for subsequent requests.
export const authAs = (user: string | User | null) => {
  vi.mocked(createServerClient).mockReturnValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: typeof user === "string" ? fakeUser(user) : user },
        error: null,
      }),
    },
    // biome-ignore lint/suspicious/noExplicitAny: test mock shape
  } as any);
};

// A no-op in files that don't mock @supabase/ssr.
export const resetAuth = () => {
  if (vi.isMockFunction(createServerClient)) createServerClient.mockReset();
};

export const insertAuthUser = (id: string, email = `${id}@testfake.local`) =>
  db.execute(
    sql`INSERT INTO auth.users (id, email, is_sso_user, is_anonymous) VALUES (${id}::uuid, ${email}, false, false)`,
  );

export type UserOptions = { email?: string } & Omit<typeof profiles.$inferInsert, "id">;

export const insertUserAndProfile = async (id: string, opts: UserOptions = {}) => {
  const { email, ...profile } = opts;
  await insertAuthUser(id, email);
  await db.insert(profiles).values({ id, ...profile });
};

// Removes users and everything of theirs that would outlive the profile:
// invites they created or redeemed (the FKs set null, leaving orphans), after
// clearing the referral links that would RESTRICT those deletes; then the
// profiles (which cascades relations, memberships and messages), then the auth rows.
export const deleteUsersAndProfiles = async (...ids: string[]) => {
  if (ids.length === 0) return;
  const isTheirs = or(inArray(invites.createdBy, ids), inArray(invites.redeemedBy, ids));
  const theirInvites = db.select({ id: invites.id }).from(invites).where(isTheirs);
  await db.update(profiles).set({ referredByInvite: null }).where(inArray(profiles.referredByInvite, theirInvites));
  await db.delete(invites).where(isTheirs);
  await db.delete(profiles).where(inArray(profiles.id, ids));
  await db.execute(sql`DELETE FROM auth.users WHERE ${inArray(sql`id`, ids)}`);
};

const createdUsers: string[] = [];
const createdPrograms: string[] = [];

// A user with a fresh id, deleted by cleanup().
export const createUser = async (opts: UserOptions = {}): Promise<string> => {
  const id = randomUUID();
  await insertUserAndProfile(id, opts);
  createdUsers.push(id);
  return id;
};

// Marks a program (say, one an API call created) for cleanup().
export const trackProgram = (id: string): string => {
  createdPrograms.push(id);
  return id;
};

// Files run in parallel against one database, and a run killed before its
// cleanup leaves rows behind, so a slug a test needs to name is unique per run.
export const uniqueSlug = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

// A program with a fresh id and a unique slug, deleted by cleanup().
export const createProgram = async ({
  slug,
  name,
  ...values
}: Partial<typeof programs.$inferInsert> = {}): Promise<string> => {
  const id = randomUUID();
  await db.insert(programs).values({ id, slug: slug ?? uniqueSlug("seed"), name: name ?? "Test Program", ...values });
  return trackProgram(id);
};

export const subscriberIdOf = async (profileId: string) =>
  (
    await db
      .select({ buttondownSubscriberId: profiles.buttondownSubscriberId })
      .from(profiles)
      .where(eq(profiles.id, profileId))
  )[0].buttondownSubscriberId;

// A real invite from createInvite; throws if one can't be made.
export const mintInvite = async (createdBy: string, opts: Partial<Parameters<typeof createInvite>[0]> = {}) => {
  const r = await createInvite({ createdBy, note: "an invite made by a test", ...opts });
  if ("error" in r) throw new Error(`mintInvite: ${r.error}`);
  const [{ id }] = await db.select({ id: invites.id }).from(invites).where(eq(invites.code, r.code));
  return { ...r, id };
};

// The auto-subscribe target. Its slug is fixed in production code, so
// concurrent test files share one row: upsert it, never delete it.
export const ensureWeeklyProgram = async (): Promise<string> => {
  await db
    .insert(programs)
    .values({ slug: "weekly-web-updates", name: "Weekly Web Updates", description: "Auto-subscribe target." })
    .onConflictDoNothing({ target: programs.slug });
  const [row] = await db.select({ id: programs.id }).from(programs).where(eq(programs.slug, "weekly-web-updates"));
  return row.id;
};

// For afterEach: resets the auth mock and deletes every program and user
// the helpers above made. A program's events go first, since they block its
// delete; deleting the program cascades its memberships, features and messages.
export const cleanup = async () => {
  resetAuth();
  const programIds = createdPrograms.splice(0);
  if (programIds.length > 0) {
    await db.delete(events).where(inArray(events.programId, programIds));
    await db.delete(programs).where(inArray(programs.id, programIds));
  }
  await deleteUsersAndProfiles(...createdUsers.splice(0));
};

// What a query rejects with when Postgres refuses it: Drizzle's error around
// the driver's.
export const failedQuery = (error: Partial<postgres.PostgresError>) =>
  new Error("Failed query", { cause: new postgres.PostgresError(error) });

// A JSON request init for app.request().
export const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
