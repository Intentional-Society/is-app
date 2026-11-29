import {
  captureException as Sentry_captureException,
  captureMessage as Sentry_captureMessage,
  flush as Sentry_flush,
  getClient as Sentry_getClient,
} from "@sentry/nextjs";
import type { User } from "@supabase/supabase-js";
import { waitUntil } from "@vercel/functions";
import { eq, sql } from "drizzle-orm";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { log } from "next-axiom";

import { appVersion, urgentReleasedAt } from "@/lib/changelog";
import { MESSAGE_BOX_FEATURE } from "@/lib/program-features";
import { isRelationValue } from "@/lib/relation-value";
import { flushSentry } from "@/lib/sentry-flush";
import { toSlug } from "@/lib/slug";

import { getAppSettings } from "./app-settings";
import { type ApiVariables, isAdmin, isE2EAccount, isUuid, requireAdmin, requireAuth } from "./auth-middleware";
import { clearAvatar, encodeAvatar, MAX_AVATAR_UPLOAD_BYTES, replaceAvatar } from "./avatars";
import {
  type ProfileResyncReason,
  runButtondownSyncForServer,
  runFirstProfileSaveForServer,
  runProfileResyncForServer,
  syncWriteEnabled,
} from "./buttondown-runner";
import { db } from "./db";
import {
  checkInvite,
  createInvite,
  deleteInvite,
  getInvitesForCreator,
  listAllInvitesForAdmin,
  parseInviteBody,
  revokeInvite,
} from "./invites";
import { deleteMemberAccount, listActiveMemberEmails, listMembersAdmin, setAdminStatus } from "./members-admin";
import {
  createMessage,
  deleteMessage,
  getSettings,
  listArchivedMessages,
  listMessages,
  parseArchiveUpdate,
  parseMessageBody,
  parseSettingsUpdate,
  setMessageArchived,
  updateMessage,
  updateSettings,
} from "./message-box";
import { asObject, fieldParser, isBoolean, NOT_AN_OBJECT, type Parsed } from "./parse";
import {
  deactivateProfile,
  getProfileForMember,
  getProfileForSelf,
  isSlugUniqueViolation,
  listCurrentIntentions,
  listHiddenMembers,
  listMembers,
  markAgreementsSigned,
  markProgramsReviewed,
  markWebUpdated,
  parseEditableProfile,
  reactivateProfile,
  removePassword,
  setPasswordFlag,
  setProfileHidden,
  syncDisplayNameToAuthMetadata,
  upsertProfile,
  withSlugPermutation,
} from "./profiles";
import {
  type FeatureVariables,
  listFeaturesForAdmin,
  requireProgramFeature,
  setFeatureAttached,
} from "./program-features";
import {
  addParticipant,
  createProgram,
  deleteProgram,
  getProgramBySlug,
  getProgramDetail,
  joinProgram,
  leaveProgram,
  listAllProgramsForAdmin,
  listPrograms,
  parseProgramCreate,
  parseProgramUpdate,
  removeParticipant,
  updateProgram,
} from "./programs";
import {
  createRelationHint,
  deleteRelationHint,
  deleteRelationValue,
  getRelationSuggestions,
  getRelationValue,
  listPendingHints,
  updateRelationValue,
} from "./relations";
import { getProfileMiniMap } from "./relations-mini-map";
import { getPersonalWeb } from "./relations-personal";
import { profiles } from "./schema";
import { listSigninsAdmin } from "./signins-admin";
import { getSystemMetrics } from "./system-metrics";
import { parseResetRequest, resetE2EUsers } from "./test-reset";

type ApiContext = Context<{ Variables: ApiVariables }>;

// The JSON body run through `parse`; a parse error answers 400. Declaring the
// body through hono/validator is also what lets Hono's RPC client accept a
// `json` key on a route with a path param. Malformed JSON is a 400 from the
// validator itself.
const jsonBody = <T extends object>(parse: (body: unknown) => Parsed<T>) =>
  validator("json", (body, c) => {
    const parsed = parse(body);
    if ("error" in parsed) return c.json({ error: (parsed as { error: string }).error }, 400);
    return parsed;
  });

// 400s unless each named path param is a UUID.
const uuidParams =
  (...names: string[]): MiddlewareHandler =>
  async (c, next) => {
    if (names.every((name) => isUuid(c.req.param(name)))) return next();
    return c.json({ error: `${names.join(" and ")} must be ${names.length > 1 ? "UUIDs" : "a UUID"}` }, 400);
  };

const resync = (profileId: string, reason: ProfileResyncReason) => runProfileResyncForServer({ profileId, reason });

// Runs `action` for the signed-in member and answers { ok: true }.
const forSelf = (action: (userId: string) => Promise<unknown>) => async (c: ApiContext) => {
  await action(c.get("user").id);
  return c.json({ ok: true });
};

// Admin "Sync now": the dry run is safe to press anytime; the UI wraps the
// write in a confirm step. The admin clicked once, so absorb brief lock
// contention rather than surfacing a "skipped" surprise — the inline
// resync's budget.
const adminSync = (write: boolean) => async (c: ApiContext) =>
  c.json(
    await runButtondownSyncForServer({
      acquiredBy: `admin:${c.get("user").id}:${write ? "write" : "dry-run"}`,
      write,
      lockRetries: 2,
      lockRetryDelayMs: 500,
    }),
  );

// Admin-only sub-router. requireAdmin runs after the main api's requireAuth
// (mounted via .route() below), so handlers here can assume an
// authenticated admin. "appsettings" leaves room for "usersettings" later.
const adminRoutes = new Hono<{ Variables: ApiVariables }>()
  .use("*", requireAdmin)
  .get("/appsettings", async (c) => c.json({ appSettings: await getAppSettings() }))
  .get("/hints", async (c) => c.json({ hints: await listPendingHints() }))
  .get("/programs", async (c) => c.json({ programs: await listAllProgramsForAdmin() }))
  .post("/programs", jsonBody(parseProgramCreate), async (c) => {
    const result = await createProgram(c.req.valid("json"));
    if ("error" in result) return c.json({ error: result.error }, 409);
    return c.json({ program: result.program }, 201);
  })
  .get("/programs/:id", async (c) => {
    const result = await getProgramDetail(c.req.param("id"));
    if ("error" in result) return c.json({ error: result.error }, 404);
    return c.json({ program: result.program });
  })
  .patch("/programs/:id", jsonBody(parseProgramUpdate), async (c) => {
    const result = await updateProgram(c.req.param("id"), c.req.valid("json"));
    if ("error" in result) return c.json(result, ({ not_found: 404, slug_conflict: 409 } as const)[result.error]);
    return c.json({ ok: true });
  })
  .delete("/programs/:id", async (c) => {
    const result = await deleteProgram(c.req.param("id"));
    if ("error" in result) return c.json(result, ({ not_found: 404, has_participants: 409 } as const)[result.error]);
    return c.json({ ok: true });
  })
  .post(
    "/programs/:id/participants",
    jsonBody(fieldParser("profileId", (v): v is string => typeof v === "string" && v !== "", "is required")),
    async (c) => {
      const result = await addParticipant(c.req.param("id"), c.req.valid("json").profileId);
      if ("error" in result) return c.json(result, result.error === "already_member" ? 409 : 404);
      return c.json({ ok: true });
    },
  )
  .delete("/programs/:id/participants/:profileId", async (c) => {
    const profileId = c.req.param("profileId");
    const result = await removeParticipant(c.req.param("id"), profileId);
    if ("error" in result) return c.json(result, 404);
    // Drop the removed program's tag off the subscriber within this request.
    await resync(profileId, "admin-remove-participant");
    return c.json({ ok: true });
  })
  .get("/programs/:id/participant-emails", async (c) =>
    c.json({ emails: await listActiveMemberEmails(c.req.param("id")) }),
  )
  .get("/programs/:id/features", async (c) => {
    const result = await listFeaturesForAdmin(c.req.param("id"));
    if ("error" in result) return c.json(result, 404);
    return c.json({ features: result.features });
  })
  .put("/programs/:id/features/:key", async (c) => {
    const result = await setFeatureAttached(c.req.param("id"), c.req.param("key"), true);
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true });
  })
  .delete("/programs/:id/features/:key", async (c) => {
    const result = await setFeatureAttached(c.req.param("id"), c.req.param("key"), false);
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true });
  })
  .get("/programs/:id/message-box", async (c) => {
    const programId = c.req.param("id");
    if (!isUuid(programId)) return c.json({ error: "not_found" }, 404);
    return c.json(await getSettings(programId));
  })
  .patch("/programs/:id/message-box", jsonBody(parseSettingsUpdate), async (c) => {
    const result = await updateSettings(c.req.param("id"), c.req.valid("json"));
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true });
  })
  .get("/programs/:id/message-box/archived", async (c) => {
    const programId = c.req.param("id");
    if (!isUuid(programId)) return c.json({ error: "not_found" }, 404);
    return c.json({ messages: await listArchivedMessages(programId) });
  })
  .patch("/programs/:id/message-box/messages/:messageId", jsonBody(parseArchiveUpdate), async (c) => {
    const { id, messageId } = c.req.param();
    const result = await setMessageArchived(id, messageId, c.req.valid("json").archived);
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true, changed: result.changed });
  })
  .delete("/programs/:id/message-box/messages/:messageId", async (c) => {
    const result = await deleteMessage(c.req.param("id"), c.req.param("messageId"));
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true });
  })
  .get("/profiles/hidden", async (c) => c.json({ members: await listHiddenMembers() }))
  .patch(
    "/profiles/:id",
    uuidParams("id"),
    jsonBody(fieldParser("hidden", isBoolean, "must be a boolean")),
    async (c) => {
      const result = await setProfileHidden({ profileId: c.req.param("id"), hidden: c.req.valid("json").hidden });
      if ("error" in result) return c.json(result, 404);
      return c.json({ ok: true });
    },
  )
  // Server-side Sentry health probe. Reports what the running function's
  // SDK was initialized with; ?send=1 also captures a test event and
  // awaits its delivery, separately from the request-end flush. The DSN
  // itself never leaves the server (its host is already public in the
  // browser bundle). GET so an admin can open it in the browser.
  .get("/sentry-check", async (c) => {
    const client = Sentry_getClient();
    const rawDsn = process.env.SENTRY_DSN;
    const report = {
      clientInitialized: client !== undefined,
      enabled: client?.getOptions().enabled ?? null,
      dsnHost: client?.getDsn()?.host ?? null,
      vercelEnv: process.env.VERCEL_ENV ?? null,
      sentryDsnSet: Boolean(rawDsn),
      sentryDsnHasWhitespace: rawDsn !== undefined && rawDsn !== rawDsn.trim(),
    };
    if (c.req.query("send") !== "1") return c.json(report);
    const eventId = Sentry_captureMessage("sentry-check test event", {
      level: "info",
      tags: { feature: "sentry-check" },
    });
    const flushed = await Sentry_flush(5000);
    return c.json({ ...report, test: { eventId, flushed } });
  })
  .post("/buttondown-sync/dry-run", adminSync(false))
  .post("/buttondown-sync/write", adminSync(true))
  .get("/members", async (c) => c.json({ members: await listMembersAdmin() }))
  .get("/signins", async (c) => c.json({ signins: await listSigninsAdmin() }))
  .get("/member-emails", async (c) => c.json({ emails: await listActiveMemberEmails() }))
  .patch(
    "/members/:id/admin",
    uuidParams("id"),
    jsonBody(fieldParser("isAdmin", isBoolean, "must be a boolean")),
    async (c) => {
      const result = await setAdminStatus(c.req.param("id"), c.req.valid("json").isAdmin, c.get("user").id);
      if ("error" in result) {
        return c.json(result, ({ self_demotion: 403, last_admin: 409, not_found: 404 } as const)[result.error]);
      }
      return c.json({ ok: true });
    },
  )
  .delete("/members/:id", uuidParams("id"), async (c) => {
    const result = await deleteMemberAccount(c.req.param("id"), c.get("user").id);
    if ("error" in result) {
      return c.json(result, ({ self_delete: 403, is_admin: 409, not_found: 404 } as const)[result.error]);
    }
    return c.json({ ok: true });
  })
  .get("/invites", async (c) => c.json({ invites: await listAllInvitesForAdmin() }))
  // Hard delete (not revoke), per the /admin/invites page. invite_hints
  // cascade, so the row and its hints go together.
  .delete("/invites/:id", uuidParams("id"), async (c) => {
    const result = await deleteInvite(c.req.param("id"));
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true });
  });

// Message-box routes, mounted at /api/programs/:id/message-box. The shared
// middleware answers 404 for a program that is archived or doesn't have the
// feature attached (docs/design-programs.md, "Access rule"). Any signed-in
// member may read when the program's visibility is "members"; admins may
// always read; only active participants may post, and authors may edit their
// own messages. Moderation (archive, restore, delete) is in the admin routes.
const messageBoxRoutes = new Hono<{ Variables: FeatureVariables }>()
  .use("*", requireProgramFeature(MESSAGE_BOX_FEATURE))
  .get("/", async (c) => {
    const user = c.get("user");
    const programId = c.req.param("id") ?? "";
    // The seeded e2e admin is a real admin row whose password sits in CI
    // secrets used by unreviewed branch code, so its admin powers are capped
    // (E2E_ADMIN_READS in auth-middleware.ts). Treat it as a plain member here:
    // no admins-only messages, no hidden or deactivated authors, no moderation.
    const [{ visibility, prompt }, adminFlag] = await Promise.all([getSettings(programId), isAdmin(user.id)]);
    const admin = adminFlag && !isE2EAccount(user);
    const canRead = visibility === "members" || admin;
    return c.json({
      visibility,
      prompt,
      canRead,
      canPost: c.get("featureParticipant"),
      canModerate: admin,
      messages: canRead ? await listMessages(programId, { id: user.id, isAdmin: admin }) : [],
    });
  })
  .post("/", jsonBody(parseMessageBody), async (c) => {
    if (!c.get("featureParticipant")) return c.json({ error: "not_participant" }, 403);
    const { id } = await createMessage({
      programId: c.req.param("id") ?? "",
      authorId: c.get("user").id,
      body: c.req.valid("json").body,
    });
    return c.json({ id }, 201);
  })
  // Authors edit their own messages. Same participant rule as posting; a
  // message that isn't theirs answers 404 whoever asks, admins included.
  .patch("/messages/:messageId", jsonBody(parseMessageBody), async (c) => {
    if (!c.get("featureParticipant")) return c.json({ error: "not_participant" }, 403);
    const result = await updateMessage({
      programId: c.req.param("id") ?? "",
      messageId: c.req.param("messageId"),
      authorId: c.get("user").id,
      body: c.req.valid("json").body,
    });
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true });
  });

// The hint routes answer a non-admin with a generic 404 — same rationale as
// /api/admin/*: don't advertise the admin surface.
const adminOnly: MiddlewareHandler<{ Variables: ApiVariables }> = async (c, next) =>
  (await isAdmin(c.get("user").id)) ? next() : c.json({ error: "not_found" }, 404);

const parseHintBody = (body: unknown): Parsed<{ relatorId: string; relateeId: string }> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const { relatorId, relateeId } = obj;
  if (!isUuid(relatorId) || !isUuid(relateeId)) return { error: "relatorId and relateeId must be UUIDs" };
  return { relatorId, relateeId };
};

// Self-heal: profiles are normally inserted by /auth/callback during
// sign-in. If that upsert failed but the session still landed, the next
// authed request creates the row.
const getOrCreateOwnProfile = async (user: User) => {
  const profile = await getProfileForSelf(user.id);
  if (profile) return profile;
  await upsertProfile(user);
  return getProfileForSelf(user.id);
};

const api = new Hono<{ Variables: ApiVariables }>()
  .basePath("/api")
  .use("*", async (c, next) => {
    const start = Date.now();
    await next();
    log.info("api request", {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      duration: Date.now() - start,
      // The auth UUID (pseudonymous, never the email) so Axiom can count
      // distinct people and per-path adoption. Unset on public and 401
      // paths, which this middleware also logs. See docs/doc-axiom.md.
      userId: (c.get("user") as User | undefined)?.id ?? null,
    });
    // next-axiom buffers events in-process and sends on a 1s throttle; a
    // frozen serverless instance silently loses any unsent batch (whole
    // cron runs went missing from Axiom this way — see docs/doc-axiom.md).
    // waitUntil keeps the instance alive until the batch is delivered
    // without delaying the response; outside Vercel it no-ops.
    waitUntil(log.flush());
    // Sentry queues the same way; this delivers anything a handler (or
    // api.onError below) captured during the request.
    flushSentry();
  })
  .use("*", requireAuth)
  .get("/hello", (c) => c.json({ message: "Hello from Intentional Society API" }))
  // Community figures for the /metrics page. Member-readable —
  // getSystemMetrics omits anything naming a not-yet-member.
  .get("/metrics", async (c) => c.json({ metrics: await getSystemMetrics() }))
  .get("/me", async (c) => {
    const user = c.get("user");
    return c.json({ id: user.id, email: user.email, profile: await getOrCreateOwnProfile(user) });
  })
  .put("/me", jsonBody(parseEditableProfile), async (c) => {
    const user = c.get("user");
    const parsed = c.req.valid("json");
    // A client can PUT /me before ever calling GET, so self-heal here too.
    // The slug backfill below sees any slug the upsert derived from auth
    // metadata.
    const existing = await getOrCreateOwnProfile(user);

    // lastUpdatedProfile still null, with a real update about to run, is
    // the first save, which fires the Buttondown inline hook below. See
    // docs/design-buttondown.md → "Inline hook on first profile save".
    const hasUpdate = Object.keys(parsed).length > 0;
    const isFirstSave = !existing?.lastUpdatedProfile && hasUpdate;

    if (hasUpdate) {
      // Slugs are stable (#188): a displayName edit never rewrites an
      // existing slug, so old profile links keep working. The slug changes
      // through exactly two paths — an explicit `slug` in the body (the
      // settings page), or a one-time derivation from displayName while the
      // slug is still null (first profile save).
      const backfillSlug =
        parsed.slug === undefined && !existing?.slug && parsed.displayName ? toSlug(parsed.displayName) || null : null;
      const update = {
        ...parsed,
        // Stamp the intention's own timestamp only when its text actually
        // changes — the /intentions cloud orders "freshest on top" by it.
        ...(parsed.currentIntention !== undefined && parsed.currentIntention !== (existing?.currentIntention ?? null)
          ? { intentionUpdatedAt: sql`now()` }
          : {}),
        lastUpdatedProfile: sql`now()`,
      };
      const write = (slug?: string | null) =>
        db
          .update(profiles)
          .set(slug === undefined ? update : { ...update, slug })
          .where(eq(profiles.id, user.id));
      try {
        // A derived-slug clash must not block the save — display names may
        // repeat — so a name twin gets a permuted (-2, -3, …) URL.
        await (backfillSlug ? withSlugPermutation(backfillSlug, write) : write());
      } catch (err) {
        // An explicitly chosen slug that clashes is the member's to fix.
        if (isSlugUniqueViolation(err) && parsed.slug !== undefined) {
          return c.json({ error: "That profile URL is already taken. Please choose a different one." }, 409);
        }
        throw err;
      }

      // Mirror a displayName edit into auth.users.user_metadata so auth
      // emails greet the member by their current name — after the DB write
      // commits, so a slug clash can't desync the two.
      if (parsed.displayName !== undefined) {
        await syncDisplayNameToAuthMetadata(user.id, parsed.displayName, user.user_metadata ?? {});
        // And into Buttondown's metadata.name, but only on a subsequent
        // save: on the first save the inline hook below owns the create and
        // seeds the name.
        if (!isFirstSave) await resync(user.id, "update-name");
      }
    }

    // Best-effort Buttondown inline hook; the runner swallows failures, so
    // even a Buttondown outage doesn't disturb this response.
    if (isFirstSave && user.email) {
      await runFirstProfileSaveForServer({ profileId: user.id, email: user.email });
    }

    return c.json({ id: user.id, email: user.email, profile: await getProfileForSelf(user.id) });
  })
  .put("/me/last-updated-web", forSelf(markWebUpdated))
  .put("/me/last-signed-agreements", forSelf(markAgreementsSigned))
  .put("/me/last-reviewed-programs", forSelf(markProgramsReviewed))
  .post("/me/deactivate", async (c) => {
    const result = await deactivateProfile(c.get("user").id);
    if ("error" in result) return c.json({ error: "profile not found" }, 404);
    return c.json({ ok: true });
  })
  .post("/me/reactivate", async (c) => {
    const result = await reactivateProfile(c.get("user").id);
    if ("error" in result) return c.json({ error: "profile not found" }, 404);
    return c.json({ ok: true });
  })
  .post(
    "/me/password-flag",
    forSelf((id) => setPasswordFlag(id, true)),
  )
  .delete("/me/password", async (c) => {
    const result = await removePassword(c.get("user").id);
    if ("error" in result) return c.json({ error: result.error }, 500);
    return c.json({ ok: true });
  })
  .post("/me/avatar", async (c) => {
    const user = c.get("user");

    const form = await c.req.parseBody().catch(() => null);
    if (!form) {
      return c.json(
        {
          error:
            "We couldn't read that upload. Try once more — if it keeps failing, please let us know with the Give Feedback link in the menu.",
        },
        400,
      );
    }
    const file = form.file;
    if (!(file instanceof File)) {
      return c.json({ error: "No image was attached. Please choose a photo." }, 400);
    }
    if (file.size > MAX_AVATAR_UPLOAD_BYTES) {
      return c.json({ error: "That image is too large. Please choose a smaller photo." }, 400);
    }
    if (!file.type.startsWith("image/")) {
      return c.json({ error: "That file isn't an image. Please choose a JPEG, PNG, or WebP." }, 400);
    }

    let webp: Buffer;
    try {
      webp = await encodeAvatar(Buffer.from(await file.arrayBuffer()));
    } catch {
      // sharp throws on bytes that do not decode as an image.
      return c.json({ error: "We couldn't read that image. Please try a JPEG or PNG." }, 400);
    }

    // A browser that can't encode WebP via canvas.toBlob falls back to
    // JPEG (see avatar-uploader.tsx), so a non-WebP arrival is that
    // fallback firing. Logged to size who's affected — Safari/iOS
    // historically — and to catch a regression. See docs/doc-axiom.md.
    if (!file.type.includes("webp")) {
      log.info("avatar webp fallback", { userId: user.id, receivedType: file.type, bytes: file.size });
    }

    // Ensure a profile row exists before pointing it at the object.
    await upsertProfile(user);
    return c.json({ avatarUrl: await replaceAvatar(user.id, webp) });
  })
  .delete("/me/avatar", forSelf(clearAvatar))
  .post("/invites", jsonBody(parseInviteBody), async (c) => {
    const result = await createInvite({ createdBy: c.get("user").id, ...c.req.valid("json") });
    if (!("error" in result)) return c.json(result, 201);
    if (result.error === "too_many_active") {
      return c.json({ error: "too_many_active_invites", limit: result.limit }, 429);
    }
    // invalid_hints — the reason names exactly what's wrong so the form can
    // call out the bad chip.
    return c.json({ error: "invalid_hints", reason: result.reason }, 400);
  })
  .get("/invites/mine", async (c) => c.json({ invites: await getInvitesForCreator(c.get("user").id) }))
  .post("/invites/:code/revoke", async (c) => {
    const user = c.get("user");
    // e2e-admin revokes only its own invites (see isE2EAccount).
    const adminFlag = !isE2EAccount(user) && (await isAdmin(user.id));
    const result = await revokeInvite({ code: c.req.param("code"), userId: user.id, isAdmin: adminFlag });
    if ("error" in result) {
      return c.json(result, ({ not_found: 404, forbidden: 403, already_redeemed: 409 } as const)[result.error]);
    }
    return c.json({ ok: true });
  })
  .get("/invites/:code/check", async (c) => c.json(await checkInvite(c.req.param("code"))))
  .get("/members", async (c) => c.json({ members: await listMembers() }))
  .get("/members/:id", async (c) => {
    const profile = await getProfileForMember(c.req.param("id"));
    if (!profile) return c.json({ error: "not_found" }, 404);
    return c.json({ profile });
  })
  .get("/intentions", async (c) => c.json({ intentions: await listCurrentIntentions() }))
  .get("/programs", async (c) => c.json({ programs: await listPrograms(c.get("user").id) }))
  // Slug lives under a /by-slug/ prefix so it doesn't collide with the
  // UUID-keyed /:id/join and /:id/leave routes.
  .get("/programs/by-slug/:slug", async (c) => {
    const result = await getProgramBySlug(c.req.param("slug"), c.get("user").id);
    if ("error" in result) return c.json({ error: "not_found" }, 404);
    return c.json({ program: result.program });
  })
  .post("/programs/:id/join", async (c) => {
    const user = c.get("user");
    const result = await joinProgram(user.id, c.req.param("id"));
    if ("error" in result) {
      return c.json(result, ({ not_found: 404, signups_closed: 409, already_joined: 409 } as const)[result.error]);
    }
    await resync(user.id, "join-program");
    return c.json({ ok: true });
  })
  .post("/programs/:id/leave", async (c) => {
    const user = c.get("user");
    const result = await leaveProgram(user.id, c.req.param("id"));
    if ("error" in result) return c.json(result, 404);
    await resync(user.id, "leave-program");
    return c.json({ ok: true });
  })
  .get("/relations/candidates", async (c) => c.json(await getRelationSuggestions(c.get("user").id)))
  .get("/relations/subgraph", async (c) => {
    // Defaults match the design: outgoing only, two hops. Toggles can
    // narrow or widen the view from the client.
    const subgraph = await getPersonalWeb({
      centerId: c.get("user").id,
      includeIncoming: c.req.query("in") === "true",
      includeOutgoing: c.req.query("out") !== "false",
      hops: c.req.query("hops") === "1" ? 1 : 2,
    });
    return c.json(subgraph);
  })
  // Read-only mini-map for a member's profile page: the profile member, their
  // strong connections, and the caller's shortest path back to them.
  .get("/relations/mini-map/:profileId", uuidParams("profileId"), async (c) =>
    c.json(await getProfileMiniMap({ viewerId: c.get("user").id, profileId: c.req.param("profileId") })),
  )
  .get("/relations/value/:relateeId", uuidParams("relateeId"), async (c) =>
    c.json({ value: await getRelationValue({ relatorId: c.get("user").id, relateeId: c.req.param("relateeId") }) }),
  )
  .put(
    "/relations/value/:relateeId",
    jsonBody(fieldParser("value", isRelationValue, "must be an integer 1..4")),
    uuidParams("relateeId"),
    async (c) => {
      const result = await updateRelationValue({
        relatorId: c.get("user").id,
        relateeId: c.req.param("relateeId"),
        value: c.req.valid("json").value,
      });
      if ("error" in result) {
        if (result.error === "self_relating") return c.json({ error: "self_relating" }, 400);
        return c.json({ error: "not_found" }, 404);
      }
      return c.json({ ok: true });
    },
  )
  // Remove the caller's own confirmed relationship with :relateeId — the "No
  // Relationship" control. relatorId is fixed to the authed user, so a
  // member can only delete their own outgoing edge. Idempotent: deleting
  // an absent relation still returns 200, so a stale UI never errors.
  .delete("/relations/value/:relateeId", uuidParams("relateeId"), async (c) => {
    await deleteRelationValue({ relatorId: c.get("user").id, relateeId: c.req.param("relateeId") });
    return c.json({ ok: true });
  })
  .post("/relations/hint", adminOnly, jsonBody(parseHintBody), async (c) => {
    const result = await createRelationHint({ ...c.req.valid("json"), hintedBy: c.get("user").id });
    if ("error" in result) {
      if (result.error === "self_relating") return c.json({ error: "self_relating" }, 400);
      return c.json({ error: "not_found" }, 404);
    }
    return c.json(result, 201);
  })
  .delete("/relations/hint/:relatorId/:relateeId", adminOnly, uuidParams("relatorId", "relateeId"), async (c) => {
    const result = await deleteRelationHint(c.req.param());
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true });
  })
  // Public deploy-identity probe for the update banner
  // (docs/strategy-deployment.md). Unauthenticated so an idle tab whose
  // session has lapsed can still detect a newer deployment — the tabs
  // most likely to be running stale code. The client polls this with a
  // plain fetch, which Skew Protection does not pin, so it resolves to
  // current production and reports that deployment's id, not the caller's.
  .get("/version", (c) => c.json({ id: process.env.VERCEL_DEPLOYMENT_ID ?? "dev", appVersion, urgentReleasedAt }))
  .route("/programs/:id/message-box", messageBoxRoutes)
  .route("/admin", adminRoutes);

// CI-only reset for the seeded e2e users. Token header is the only
// gate — preview and prod share the same Supabase, so a VERCEL_ENV gate
// here would be theatre against a token that already mutates prod data.
// 404s on missing/wrong token to avoid advertising the endpoint.
//
// An optional JSON body narrows the reset to one account and picks the
// state it is left in: { account?: "regular" | "admin", state?: "fresh" |
// "onboarded" }. No body resets every account to fresh. See
// src/server/test-reset.ts.
api.post("/_test/reset", async (c) => {
  const token = c.req.header("x-ci-reset-token");
  if (!token || token !== process.env.CI_RESET_TOKEN) {
    return c.json({ error: "not_found" }, 404);
  }
  let body: unknown;
  const raw = await c.req.text();
  if (raw.trim() !== "") {
    try {
      body = JSON.parse(raw);
    } catch {
      return c.json({ error: "invalid JSON" }, 400);
    }
  }
  const request = parseResetRequest(body);
  if ("error" in request) return c.json({ error: request.error }, 400);
  return c.json(await resetE2EUsers(request));
});

// Vercel cron entrypoint. Vercel attaches `Authorization: Bearer
// $CRON_SECRET` when invoking scheduled crons; we reject anything else
// with 401. GET because Vercel cron invokes endpoints via HTTP GET.
api.get("/cron/buttondown-sync", async (c) => {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || c.req.header("authorization") !== `Bearer ${cronSecret}`) {
    return c.json({ error: "unauthorized" }, 401);
  }
  const result = await runButtondownSyncForServer({
    acquiredBy: `cron:${new Date().toISOString()}`,
    write: syncWriteEnabled(),
    // Inline resyncs hold the lock for ~1s each, and a daily cron can
    // realistically collide with one. Skipping costs 24h of drift, so wait
    // up to 10s — well under Vercel's 300s function timeout and far longer
    // than any inline run. Contention past that means the prior cron is
    // genuinely stuck, and the runner's Sentry warning surfaces it.
    lockRetries: 20,
    lockRetryDelayMs: 500,
  });
  // A 500 when any profile failed lights up Vercel's cron dashboard (it
  // doesn't retry, so this is signal only; the runner's Sentry capture
  // pages). Skipped runs (api-key-missing, lock-held) stay 200: they aren't
  // failures from the cron's point of view.
  return c.json(result, result.status === "ok" && result.summary.errors > 0 ? 500 : 200);
});

// Hono's default error handler logs to the console and answers 500
// itself, so a thrown API error never reaches Next's onRequestError hook
// or Sentry. Report it here; the request middleware above runs after
// this handler and flushes the event. HTTPException responses pass
// through untouched, as in Hono's default.
api.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  Sentry_captureException(err, {
    tags: { feature: "api" },
    extra: { method: c.req.method, path: c.req.path },
  });
  log.error("api error", { method: c.req.method, path: c.req.path, error: err.message });
  return c.text("Internal Server Error", 500);
});

export type ApiRoutes = typeof api;
export default api;
