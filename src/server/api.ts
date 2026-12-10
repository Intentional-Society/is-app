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
import {
  COMMENT_BODY_MAX,
  countActiveWishes,
  createWish,
  createWishComment,
  deleteWish,
  deleteWishComment,
  getOwnWish,
  getVisibleWish,
  isWishReactionEmoji,
  listActiveWishesForMember,
  listAllActiveWishesForDiscover,
  listMyWishes,
  listWishComments,
  listWishReactions,
  parseWishCreate,
  parseWishUpdate,
  toggleWishReaction,
  updateWish,
} from "./wishes";

type ApiContext = Context<{ Variables: ApiVariables }>;

// Hono's own test for a JSON media type.
const JSON_MEDIA_TYPE = /^application\/([\w.-]+\+)?json$/i;

// The JSON body run through `parse`; a parse error answers 400. Going through
// hono/validator also types the RPC client's `json` input. The validator hands
// a non-JSON Content-Type an empty body without reading it, so that is a 400
// here rather than a silent no-op.
const jsonBody = <T extends object>(parse: (body: unknown) => Parsed<T>) =>
  validator("json", (body, c) => {
    const mediaType = c.req.header("content-type")?.split(";")[0].trim() ?? "";
    if (!JSON_MEDIA_TYPE.test(mediaType)) return c.json({ error: "Content-Type must be application/json" }, 400);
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

// Admin "Sync now". Waits out brief lock contention, as the inline resync does,
// rather than answer "skipped" to a single click.
const adminSync = (write: boolean) => async (c: ApiContext) =>
  c.json(
    await runButtondownSyncForServer({
      acquiredBy: `admin:${c.get("user").id}:${write ? "write" : "dry-run"}`,
      write,
      lockRetries: 2,
      lockRetryDelayMs: 500,
    }),
  );

// Mounted under the main api's requireAuth, so handlers here have an
// authenticated admin.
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
    jsonBody(fieldParser("hidden", isBoolean, "must be a boolean")),
    uuidParams("id"),
    async (c) => {
      const result = await setProfileHidden({ profileId: c.req.param("id"), hidden: c.req.valid("json").hidden });
      if ("error" in result) return c.json(result, 404);
      return c.json({ ok: true });
    },
  )
  // Sentry health probe: how the server SDK was initialized, and with ?send=1 a
  // test event and its delivery. Only the DSN's host leaves the server, and the
  // browser bundle already has it. GET, so an admin can open it in a browser.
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
    jsonBody(fieldParser("isAdmin", isBoolean, "must be a boolean")),
    uuidParams("id"),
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
  // A hard delete; invite_hints cascade.
  .delete("/invites/:id", uuidParams("id"), async (c) => {
    const result = await deleteInvite(c.req.param("id"));
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true });
  });

// Mounted at /api/programs/:id/message-box; 404 for an archived program or one
// without the feature (docs/design-programs.md, "Access rule"). Members read
// when visibility is "members", admins always; only active participants post.
// Moderation is in the admin routes.
const messageBoxRoutes = new Hono<{ Variables: FeatureVariables }>()
  .use("*", requireProgramFeature(MESSAGE_BOX_FEATURE))
  .get("/", async (c) => {
    const user = c.get("user");
    const programId = c.req.param("id") ?? "";
    // The e2e admin's password is reachable from unreviewed branch code, so it
    // reads as a plain member here (see E2E_ADMIN_READS in auth-middleware.ts).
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
  // Authors only: someone else's message is a 404, even for an admin, so its
  // existence isn't revealed.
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

// A generic 404, so the admin surface isn't advertised.
const adminOnly: MiddlewareHandler<{ Variables: ApiVariables }> = async (c, next) =>
  (await isAdmin(c.get("user").id)) ? next() : c.json({ error: "not_found" }, 404);

const parseHintBody = (body: unknown): Parsed<{ relatorId: string; relateeId: string }> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const { relatorId, relateeId } = obj;
  if (!isUuid(relatorId) || !isUuid(relateeId)) return { error: "relatorId and relateeId must be UUIDs" };
  return { relatorId, relateeId };
};

// /auth/callback normally inserts the profile; if that failed but the session
// landed, this creates it.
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
      // Pseudonymous, never the email; null on public and 401 paths.
      userId: (c.get("user") as User | undefined)?.id ?? null,
    });
    // next-axiom batches in-process, and a frozen serverless instance loses the
    // unsent batch (docs/doc-axiom.md). waitUntil keeps the instance alive
    // without delaying the response.
    waitUntil(log.flush());
    // Delivers what handlers and api.onError captured.
    flushSentry();
  })
  .use("*", requireAuth)
  .get("/hello", (c) => c.json({ message: "Hello from Intentional Society API" }))
  // Member-readable: nothing in it names a not-yet-member.
  .get("/metrics", async (c) => c.json({ metrics: await getSystemMetrics() }))
  .get("/me", async (c) => {
    const user = c.get("user");
    return c.json({ id: user.id, email: user.email, profile: await getOrCreateOwnProfile(user) });
  })
  .put("/me", jsonBody(parseEditableProfile), async (c) => {
    const user = c.get("user");
    const parsed = c.req.valid("json");
    // A client can PUT before ever calling GET.
    const existing = await getOrCreateOwnProfile(user);

    // Fires the Buttondown first-save hook (design doc, "Inline hook on first
    // profile save").
    const hasUpdate = Object.keys(parsed).length > 0;
    const isFirstSave = !existing?.lastUpdatedProfile && hasUpdate;

    if (hasUpdate) {
      // Slugs are stable (#188), so profile links keep working. One changes only
      // by an explicit `slug`, or is derived once from displayName while null.
      const backfillSlug =
        parsed.slug === undefined && !existing?.slug && parsed.displayName ? toSlug(parsed.displayName) || null : null;
      const update = {
        ...parsed,
        // Only on a real change: the /intentions cloud orders by it.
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
        // Display names repeat, so a derived slug that clashes gets -2, -3, ….
        await (backfillSlug ? withSlugPermutation(backfillSlug, write) : write());
      } catch (err) {
        // An explicitly chosen slug that clashes is the member's to fix.
        if (isSlugUniqueViolation(err) && parsed.slug !== undefined) {
          return c.json({ error: "That profile URL is already taken. Please choose a different one." }, 409);
        }
        throw err;
      }

      // Auth emails greet the member by this name. Mirrored after the write, so
      // a slug clash can't desync the two.
      if (parsed.displayName !== undefined) {
        await syncDisplayNameToAuthMetadata(user.id, parsed.displayName, user.user_metadata ?? {});
        // On a first save, the hook below seeds the name.
        if (!isFirstSave) await resync(user.id, "update-name");
      }
    }

    // Swallows its failures.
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

    // Non-WebP means the uploader's JPEG fallback fired (avatar-uploader.tsx);
    // logged to size who's affected and catch a regression.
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
    // The reason lets the form point at the bad chip.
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
  .get("/intentions", async (c) => {
    const intentions = await listCurrentIntentions();
    return c.json({ intentions });
  })
  .get("/wishes", async (c) => {
    const user = c.get("user");
    const wishList = await listMyWishes(user.id);
    return c.json({ wishes: wishList });
  })
  .post("/wishes", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid JSON" }, 400);
    }
    const parsed = parseWishCreate(body);
    if ("error" in parsed) return c.json({ error: parsed.error }, 400);
    const user = c.get("user");
    const activeCount = await countActiveWishes(user.id);
    if (activeCount >= 30) return c.json({ error: "wish_limit_reached" }, 422);
    const result = await createWish({ authorId: user.id, ...parsed });
    return c.json({ wish: result.wish }, 201);
  })
  .patch(
    "/wishes/:id",
    validator("json", (body, c) => {
      const parsed = parseWishUpdate(body);
      if ("error" in parsed) return c.json({ error: parsed.error }, 400);
      return parsed;
    }),
    async (c) => {
      const user = c.get("user");
      const id = c.req.param("id");
      if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
      const data = c.req.valid("json");
      // Reactivating counts against the limit the same as creating.
      if (data.status === "active") {
        const current = await getOwnWish(id, user.id);
        if (!current) return c.json({ error: "not_found" }, 404);
        if (current.status !== "active") {
          const activeCount = await countActiveWishes(user.id);
          if (activeCount >= 30) return c.json({ error: "wish_limit_reached" }, 422);
        }
      }
      const result = await updateWish({ id, authorId: user.id, ...data });
      if ("error" in result) return c.json({ error: result.error }, 404);
      return c.json({ wish: result.wish });
    },
  )
  .delete("/wishes/:id", async (c) => {
    const user = c.get("user");
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
    const result = await deleteWish({ id, authorId: user.id });
    if ("error" in result) return c.json({ error: result.error }, 404);
    return c.json({ ok: true });
  })
  .get("/wishes/discover", async (c) => {
    const user = c.get("user");
    const result = await listAllActiveWishesForDiscover(user.id);
    return c.json(result);
  })
  .get("/wishes/:id/reactions", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
    const user = c.get("user");
    const wish = await getVisibleWish(id, user.id);
    if (!wish) return c.json({ error: "not_found" }, 404);
    const result = await listWishReactions(id, user.id);
    return c.json(result);
  })
  .post(
    "/wishes/:id/reactions",
    validator("json", (body, c) => {
      const obj = (body ?? {}) as Record<string, unknown>;
      if (!isWishReactionEmoji(obj.emoji)) return c.json({ error: "invalid emoji" }, 400);
      return { emoji: obj.emoji };
    }),
    async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
      const user = c.get("user");
      const wish = await getVisibleWish(id, user.id);
      if (!wish) return c.json({ error: "not_found" }, 404);
      if (wish.status !== "active") return c.json({ error: "not_found" }, 404);
      if (wish.authorId === user.id) return c.json({ error: "forbidden" }, 403);
      const result = await toggleWishReaction({ wishId: id, authorId: user.id, emoji: c.req.valid("json").emoji });
      return c.json(result);
    },
  )
  .get("/wishes/:id/comments", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
    const user = c.get("user");
    const wish = await getVisibleWish(id, user.id);
    if (!wish) return c.json({ error: "not_found" }, 404);
    const comments = await listWishComments(id, user.id);
    return c.json({ comments });
  })
  .post(
    "/wishes/:id/comments",
    validator("json", (body, c) => {
      const obj = (body ?? {}) as Record<string, unknown>;
      if (typeof obj.body !== "string" || !obj.body.trim()) return c.json({ error: "body is required" }, 400);
      if (obj.body.trim().length > COMMENT_BODY_MAX) {
        return c.json({ error: `comment must be ${COMMENT_BODY_MAX} characters or fewer` }, 400);
      }
      return { body: obj.body.trim() };
    }),
    async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
      const user = c.get("user");
      const wish = await getVisibleWish(id, user.id);
      if (!wish) return c.json({ error: "not_found" }, 404);
      if (wish.status !== "active") return c.json({ error: "not_found" }, 404);
      const result = await createWishComment({ wishId: id, authorId: user.id, body: c.req.valid("json").body });
      return c.json({ comment: result.comment }, 201);
    },
  )
  .delete("/wishes/:id/comments/:commentId", async (c) => {
    const id = c.req.param("id");
    const commentId = c.req.param("commentId");
    if (!isUuid(id) || !isUuid(commentId)) return c.json({ error: "not_found" }, 404);
    const user = c.get("user");
    const result = await deleteWishComment({ id: commentId, authorId: user.id, wishId: id });
    if ("error" in result) return c.json({ error: result.error }, 404);
    return c.json({ ok: true });
  })
  .get("/members/:id/wishes", async (c) => {
    const memberId = c.req.param("id");
    if (!isUuid(memberId)) return c.json({ error: "not_found" }, 404);
    // Reuse the same visibility check as GET /members/:id — returns null for hidden/deactivated.
    const profile = await getProfileForMember(memberId);
    if (!profile) return c.json({ error: "not_found" }, 404);
    const wishList = await listActiveWishesForMember(profile.id);
    return c.json({ wishes: wishList });
  })
  .get("/programs", async (c) => {
    const user = c.get("user");
    const programsList = await listPrograms(user.id);
    return c.json({ programs: programsList });
  })
  // Slug lives under a /by-slug/ prefix so it doesn't collide with the
  // UUID-keyed /:id/join and /:id/leave routes above.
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
    // Defaults: outgoing only, two hops.
    const subgraph = await getPersonalWeb({
      centerId: c.get("user").id,
      includeIncoming: c.req.query("in") === "true",
      includeOutgoing: c.req.query("out") !== "false",
      hops: c.req.query("hops") === "1" ? 1 : 2,
    });
    return c.json(subgraph);
  })
  // The profile member, their strong connections, and the caller's path to them.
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
  // "No relationship": deletes only the caller's own edge. Idempotent, so a
  // stale UI never errors.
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
  // The update banner's probe (docs/strategy-deployment.md). Public, so an idle
  // tab with a lapsed session, the likeliest to run stale code, still detects a
  // new deployment. Skew Protection doesn't pin a plain fetch, so this reports
  // current production's id.
  .get("/version", (c) => c.json({ id: process.env.VERCEL_DEPLOYMENT_ID ?? "dev", appVersion, urgentReleasedAt }))
  .route("/programs/:id/message-box", messageBoxRoutes)
  .route("/admin", adminRoutes);

// CI-only reset for the seeded e2e users, gated by the token alone: preview and
// prod share one Supabase, so an environment gate would add nothing. A wrong
// token is a 404, so the endpoint isn't advertised. The optional body is
// { account?, state? }; see test-reset.ts.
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

// Vercel cron calls with GET and `Authorization: Bearer $CRON_SECRET`.
api.get("/cron/buttondown-sync", async (c) => {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || c.req.header("authorization") !== `Bearer ${cronSecret}`) {
    return c.json({ error: "unauthorized" }, 401);
  }
  const result = await runButtondownSyncForServer({
    acquiredBy: `cron:${new Date().toISOString()}`,
    write: syncWriteEnabled(),
    // A skipped cron costs a day of drift, so wait up to 10s for an inline
    // resync to finish; longer contention means a stuck run, which pages.
    lockRetries: 20,
    lockRetryDelayMs: 500,
  });
  // A 500 flags profile errors on Vercel's cron dashboard (which doesn't
  // retry). Skipped runs aren't failures.
  return c.json(result, result.status === "ok" && result.summary.errors > 0 ? 500 : 200);
});

// Hono answers a thrown error itself, so it never reaches Next's
// onRequestError or Sentry. The request middleware flushes what this reports.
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
