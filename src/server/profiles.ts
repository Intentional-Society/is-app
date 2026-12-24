import { captureException as Sentry_captureException } from "@sentry/nextjs";
import type { User } from "@supabase/supabase-js";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";

import { isUuid } from "@/lib/guards";
import { nextSlug, toSlug } from "@/lib/slug";
import { supabaseAdmin } from "@/lib/supabase/admin";

import { attachAvatarUrls } from "./avatars";
import { isListed } from "./conditions";
import { db } from "./db";
import { asObject, NOT_AN_OBJECT, type Parsed } from "./parse";
import { pgError } from "./pg-error";
import { authUsers, profiles } from "./schema";

// No avatar field: avatars go through POST /api/me/avatar.
export const EDITABLE_PROFILE_FIELDS = [
  "displayName",
  "slug",
  "bio",
  "keywords",
  "location",
  "supplementaryInfo",
  "emergencyContact",
  "currentIntention",
] as const;

type EditableField = (typeof EDITABLE_PROFILE_FIELDS)[number];

export type EditableProfileInput = Partial<{
  displayName: string | null;
  slug: string;
  bio: string | null;
  keywords: string[];
  location: string | null;
  supplementaryInfo: string | null;
  emergencyContact: string | null;
  currentIntention: string | null;
}>;

const isNullableString = (v: unknown): v is string | null => v === null || typeof v === "string";

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string");

// Unknown keys fail, so fields like isAdmin can't be set through PUT /me.
export const parseEditableProfile = (body: unknown): Parsed<EditableProfileInput> => {
  const input = asObject(body);
  if (!input) return NOT_AN_OBJECT;
  const out: EditableProfileInput = {};

  for (const key of Object.keys(input)) {
    if (!(EDITABLE_PROFILE_FIELDS as readonly string[]).includes(key)) {
      return { error: `unknown or non-editable field: ${key}` };
    }
  }

  for (const key of EDITABLE_PROFILE_FIELDS) {
    if (!(key in input)) continue;
    const value = input[key];
    if (key === "keywords") {
      if (!isStringArray(value)) {
        return { error: "keywords must be an array of strings" };
      }
      out.keywords = [...new Set(value)];
    } else if (key === "slug") {
      // "Aria Chen!" lands as "aria-chen". One that normalizes to nothing is
      // rejected, not nulled, so a member can't lose their URL by accident.
      if (typeof value !== "string" || toSlug(value) === "") {
        return { error: "slug must contain at least one letter or number" };
      }
      const slug = toSlug(value);
      // /members/<uuid> always means an id, so such a slug would open nobody, or
      // somebody else.
      if (isUuid(slug)) return { error: "Please choose a profile URL that isn't a member ID." };
      out.slug = slug;
    } else {
      if (!isNullableString(value)) {
        return { error: `${key} must be a string or null` };
      }
      out[key as Exclude<EditableField, "keywords" | "slug">] = value;
    }
  }

  return out;
};

export const isSlugUniqueViolation = (err: unknown): boolean =>
  pgError(err)?.constraint_name === "profiles_slug_unique";

// Matters only under a pile-up of same-name members.
const MAX_SLUG_ATTEMPTS = 9;

// Runs `write` with a derived slug, permuting (-2, -3, …) on each clash so a
// name twin still gets a readable URL (#188). Past the cap it writes a null
// slug (a UUID URL). Explicitly chosen slugs never come through here.
export const withSlugPermutation = async <T>(slug: string, write: (slug: string | null) => Promise<T>): Promise<T> => {
  // Permuting "" would make "-2" the whole URL, and /members/<uuid> always means
  // an id.
  if (slug === "" || isUuid(slug)) return write(null);
  let candidate: string = slug;
  for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
    try {
      return await write(candidate);
    } catch (err) {
      if (!isSlugUniqueViolation(err)) throw err;
      candidate = nextSlug(candidate);
    }
  }
  return write(null);
};

// `created` gates once-per-member side effects such as auto-subscribe. DO
// NOTHING returns no rows on conflict, so any row means a first sign-in.
export const upsertProfile = async (user: User): Promise<{ created: boolean }> => {
  const displayName = (user.user_metadata?.displayName as string | undefined) ?? null;
  const slug = displayName ? toSlug(displayName) || null : null;

  const insert = (s: string | null) =>
    db
      .insert(profiles)
      .values({ id: user.id, displayName, slug: s })
      .onConflictDoNothing({ target: profiles.id })
      .returning({ id: profiles.id });

  const rows = slug === null ? await insert(null) : await withSlugPermutation(slug, insert);
  return { created: rows.length > 0 };
};

// Copies a displayName edit into auth.users.user_metadata, so auth emails greet
// the member by their current name (docs/design-emails.md). Spreads the
// existing metadata so GoTrue's own fields survive. A failure is reported, not
// thrown: the profile save stands and the greeting stays stale.
export const syncDisplayNameToAuthMetadata = async (
  userId: string,
  displayName: string | null,
  existingMetadata: Record<string, unknown>,
): Promise<void> => {
  try {
    const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      user_metadata: { ...existingMetadata, displayName },
    });
    if (error) throw error;
  } catch (err) {
    Sentry_captureException(err, {
      tags: { area: "profile.metadata_sync" },
      extra: { userId },
    });
  }
};

export type ProfileForSelf = {
  id: string;
  displayName: string | null;
  slug: string | null;
  bio: string | null;
  keywords: string[];
  location: string | null;
  supplementaryInfo: string | null;
  referredBy: string | null;
  referredByLegacy: string | null;
  avatarUrl: string | null;
  emergencyContact: string | null;
  currentIntention: string | null;
  intentionUpdatedAt: Date | null;
  deactivatedAt: Date | null;
  hasPassword: boolean;
  isAdmin: boolean;
  hidden: boolean;
  lastSignedAgreements: Date | null;
  lastUpdatedProfile: Date | null;
  lastReviewedPrograms: Date | null;
  lastUpdatedWeb: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export const getProfileForSelf = async (userId: string): Promise<ProfileForSelf | null> => {
  const [row] = await db
    .select({
      id: profiles.id,
      displayName: profiles.displayName,
      slug: profiles.slug,
      bio: profiles.bio,
      keywords: profiles.keywords,
      location: profiles.location,
      supplementaryInfo: profiles.supplementaryInfo,
      referredBy: profiles.referredBy,
      referredByLegacy: profiles.referredByLegacy,
      avatarPath: profiles.avatarPath,
      emergencyContact: profiles.emergencyContact,

      currentIntention: profiles.currentIntention,
      intentionUpdatedAt: profiles.intentionUpdatedAt,
      deactivatedAt: profiles.deactivatedAt,
      hasPassword: profiles.hasPassword,
      isAdmin: profiles.isAdmin,
      hidden: profiles.hidden,
      lastSignedAgreements: profiles.lastSignedAgreements,
      lastUpdatedProfile: profiles.lastUpdatedProfile,
      lastReviewedPrograms: profiles.lastReviewedPrograms,
      lastUpdatedWeb: profiles.lastUpdatedWeb,
      createdAt: profiles.createdAt,
      updatedAt: profiles.updatedAt,
    })
    .from(profiles)
    .where(eq(profiles.id, userId));

  if (!row) return null;
  const [profile] = await attachAvatarUrls([row]);
  return profile;
};

// Updates one profile row; not_found when no row has the id.
const updateProfile = async (
  id: string,
  set: PgUpdateSetSource<typeof profiles>,
): Promise<{ ok: true } | { error: "not_found" }> => {
  const rows = await db.update(profiles).set(set).where(eq(profiles.id, id)).returning({ id: profiles.id });
  return rows.length > 0 ? { ok: true } : { error: "not_found" };
};

// /myweb's Done button; feeds others' "recently active" suggestions.
export const markWebUpdated = (userId: string) => updateProfile(userId, { lastUpdatedWeb: sql`now()` });

// The "I agree" button on /welcome/agreements.
export const markAgreementsSigned = (userId: string) => updateProfile(userId, { lastSignedAgreements: sql`now()` });

// The "Done" button on /welcome/programs.
export const markProgramsReviewed = (userId: string) => updateProfile(userId, { lastReviewedPrograms: sql`now()` });

export type ProfileForMember = {
  id: string;
  slug: string | null;
  displayName: string | null;
  bio: string | null;
  keywords: string[];
  location: string | null;
  supplementaryInfo: string | null;
  avatarUrl: string | null;
  email: string | null;
  currentIntention: string | null;
  intentionUpdatedAt: Date | null;
  createdAt: Date;
};

// By UUID or slug, so /members/aria-chen and /members/<uuid> both work. A UUID
// is only ever an id. Never returns hidden or deactivated profiles, even to
// admins.
export const getProfileForMember = async (idOrSlug: string): Promise<ProfileForMember | null> => {
  const match = eq(isUuid(idOrSlug) ? profiles.id : profiles.slug, idOrSlug);
  const where = and(match, isListed);

  const [row] = await db
    .select({
      id: profiles.id,
      slug: profiles.slug,
      displayName: profiles.displayName,
      bio: profiles.bio,
      keywords: profiles.keywords,
      location: profiles.location,
      supplementaryInfo: profiles.supplementaryInfo,
      avatarPath: profiles.avatarPath,

      email: authUsers.email,
      currentIntention: profiles.currentIntention,
      intentionUpdatedAt: profiles.intentionUpdatedAt,
      createdAt: profiles.createdAt,
    })
    .from(profiles)
    .innerJoin(authUsers, eq(authUsers.id, profiles.id))
    .where(where);

  if (!row) return null;
  const [profile] = await attachAvatarUrls([row]);
  return profile;
};

export type MemberSummary = {
  id: string;
  slug: string | null;
  displayName: string;
  location: string | null;
  keywords: string[];
  avatarUrl: string | null;
};

const memberSummaryColumns = {
  id: profiles.id,
  slug: profiles.slug,
  displayName: profiles.displayName,
  location: profiles.location,
  keywords: profiles.keywords,
  avatarPath: profiles.avatarPath,
};

// A bio marks a set-up profile: the form requires one, and a row without is a
// member mid-onboarding. Content rather than lastUpdatedProfile, because
// CSV-imported members have bios without ever saving in the app.
const hasSetUpProfile = sql`btrim(coalesce(${profiles.bio}, '')) <> ''`;

// The directory: onboarded members who aren't hidden or deactivated. Admins
// see the same list.
export const listMembers = async (): Promise<MemberSummary[]> => {
  const rows = await db
    .select(memberSummaryColumns)
    .from(profiles)
    .where(and(isNotNull(profiles.displayName), hasSetUpProfile, isListed))
    .orderBy(asc(profiles.displayName));
  return (await attachAvatarUrls(rows)) as MemberSummary[];
};

export type IntentionSummary = {
  id: string;
  slug: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  currentIntention: string;
  intentionUpdatedAt: Date | null;
};

// Freshest first: the /intentions cloud draws the newest on top and largest.
export const listCurrentIntentions = async (): Promise<IntentionSummary[]> => {
  const where = and(isNotNull(profiles.displayName), sql`btrim(${profiles.currentIntention}) <> ''`, isListed);
  const rows = await db
    .select({
      id: profiles.id,
      slug: profiles.slug,
      displayName: profiles.displayName,
      avatarPath: profiles.avatarPath,
      currentIntention: profiles.currentIntention,
      intentionUpdatedAt: profiles.intentionUpdatedAt,
    })
    .from(profiles)
    .where(where)
    .orderBy(sql`${profiles.intentionUpdatedAt} desc nulls last`);
  return (await attachAvatarUrls(rows)) as IntentionSummary[];
};

// For the admin page. Includes nameless profiles, which can be hidden before
// onboarding finishes.
export const listHiddenMembers = async (): Promise<MemberSummary[]> => {
  const rows = await db
    .select(memberSummaryColumns)
    .from(profiles)
    .where(eq(profiles.hidden, true))
    .orderBy(asc(profiles.displayName));
  return (await attachAvatarUrls(rows)) as MemberSummary[];
};

export const setProfileHidden = (params: { profileId: string; hidden: boolean }) =>
  updateProfile(params.profileId, { hidden: params.hidden });

export const deactivateProfile = (userId: string) => updateProfile(userId, { deactivatedAt: new Date() });

export const reactivateProfile = (userId: string) => updateProfile(userId, { deactivatedAt: null });

export const setPasswordFlag = (userId: string, hasPassword: boolean) => updateProfile(userId, { hasPassword });

// Replaces the password with an unguessable one, leaving email sign-in. The
// admin API is the only server-side path to a password.
export const removePassword = async (userId: string): Promise<{ ok: true } | { error: string }> => {
  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password: crypto.randomUUID() });
  if (error) return { error: error.message };
  await setPasswordFlag(userId, false);
  return { ok: true };
};
