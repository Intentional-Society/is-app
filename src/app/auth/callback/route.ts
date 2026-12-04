import { captureException as Sentry_captureException, captureMessage as Sentry_captureMessage } from "@sentry/nextjs";
import { and, eq, sql } from "drizzle-orm";
import { type NextRequest, NextResponse } from "next/server";
import { log } from "next-axiom";

import { safeRedirectPath } from "@/lib/safe-redirect";
import { flushSentry } from "@/lib/sentry-flush";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/server/db";
import { isActiveInvite, isMultiUseCode, redeemMultiUseInvite } from "@/server/invites";
import { upsertProfile } from "@/server/profiles";
import { autoSubscribeNewMember } from "@/server/programs";
import { materializeInviteRelations } from "@/server/relations";
import { invites, profiles } from "@/server/schema";

// A failure is reported and swallowed, never breaking sign-in; the member can
// join from /programs.
const tryAutoSubscribe = async (userId: string): Promise<void> => {
  try {
    await autoSubscribeNewMember(userId);
  } catch (err) {
    Sentry_captureException(err);
  }
};

// The only `type` values our templates emit; narrowing here avoids trusting the
// query string with an `as EmailOtpType` cast.
const ALLOWED_TYPES = ["email", "recovery"] as const;
type AllowedType = (typeof ALLOWED_TYPES)[number];

const isAllowedType = (v: string | null): v is AllowedType =>
  v !== null && (ALLOWED_TYPES as readonly string[]).includes(v);

// `token_hash` and `invite` are reflected from the query string into the form.
const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// An interstitial that POSTs straight back here to verify. Link scanners (such
// as Microsoft Safe Links) prefetch with GET, and verifying on GET let them
// spend the single-use token before the member's click (`otp_expired`, #325).
// Scanners don't submit forms. <noscript> offers a Continue button.
const transitPage = (params: {
  tokenHash: string;
  type: AllowedType;
  invite: string | null;
  next: string | null;
}): NextResponse => {
  const fields = [
    `<input type="hidden" name="token_hash" value="${escapeHtml(params.tokenHash)}">`,
    `<input type="hidden" name="type" value="${params.type}">`,
    params.invite ? `<input type="hidden" name="invite" value="${escapeHtml(params.invite)}">` : "",
    params.next ? `<input type="hidden" name="next" value="${escapeHtml(params.next)}">` : "",
  ].join("");

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Signing you in…</title>
</head>
<body style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:Canvas;color:CanvasText;">
  <main style="min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;text-align:center;">
    <p style="font-size:18px;margin:0;">Signing you in…</p>
    <form id="verify" method="POST" action="/auth/callback">
      ${fields}
      <noscript>
        <p style="font-size:14px;color:GrayText;margin:0 0 12px;">JavaScript is off — tap to continue.</p>
        <button type="submit" style="padding:12px 24px;font-size:16px;font-weight:bold;color:ButtonText;background:ButtonFace;border:1px solid ButtonBorder;border-radius:6px;cursor:pointer;">Continue</button>
      </noscript>
    </form>
    <script>document.getElementById("verify").submit();</script>
  </main>
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      // It holds the one-time token.
      "cache-control": "no-store",
    },
  });
};

// The link target. Renders the transit page and never spends the token.
export function GET(request: NextRequest): NextResponse {
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  const invite = request.nextUrl.searchParams.get("invite");
  const rawNext = request.nextUrl.searchParams.get("next");
  const safeNext = rawNext ? safeRedirectPath(rawNext) : null;
  const next = safeNext && safeNext !== "/" ? safeNext : null;

  if (!tokenHash || !isAllowedType(type)) {
    return NextResponse.redirect(new URL("/signin?error=missing_token", request.url));
  }

  return transitPage({ tokenHash, type, invite, next });
}

// Verifies, from the transit form's submit. Redirects are 303, so the browser
// follows them with GET.
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    return await verifyAndRedirect(request);
  } finally {
    // Outside the Hono app's flushing middleware.
    flushSentry();
  }
}

async function verifyAndRedirect(request: NextRequest): Promise<NextResponse> {
  const redirect = (path: string) => NextResponse.redirect(new URL(path, request.url), 303);
  const form = await request.formData();
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" && value.length > 0 ? value : null;
  };

  const tokenHash = field("token_hash");
  const type = field("type");
  if (!tokenHash || !isAllowedType(type)) return redirect("/signin?error=missing_token");
  const invite = field("invite");
  const nextPath = safeRedirectPath(field("next"));

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error || !data.user) return redirect("/signin?error=verify_failed");

  if (type === "recovery") return redirect("/auth/reset-password");

  if (!invite) {
    let result: { created: boolean };
    try {
      result = await upsertProfile(data.user);
    } catch (err) {
      Sentry_captureException(err, {
        tags: { feature: "auth-callback", path: "profile-upsert" },
        extra: { userId: data.user.id },
      });
      log.warn("profile upsert failed", {
        userId: data.user.id,
        error: err instanceof Error ? err.message : String(err),
      });
      await log.flush();
      return redirect("/signin?error=profile_error");
    }
    if (result.created) await tryAutoSubscribe(data.user.id);
    return redirect(nextPath);
  }

  const displayName = (data.user.user_metadata?.displayName as string | undefined) ?? null;
  const userId = data.user.id;
  let result: { wasNewProfile: boolean; multiUse: boolean };
  try {
    if (await isMultiUseCode(invite)) {
      const joined = await redeemMultiUseInvite({ code: invite, userId, displayName });
      if (!joined) throw new InviteInvalid();
      result = { wasNewProfile: joined.created, multiUse: true };
    } else {
      result = { ...(await redeemSingleUse({ code: invite, userId, displayName })), multiUse: false };
    }
  } catch (err) {
    if (err instanceof InviteInvalid) {
      await supabase.auth.signOut();
      return redirect("/signin?error=invite_invalid");
    }
    // A real database failure. Logged to Axiom too, since this route is outside
    // the Hono request logger and answers 303, not 5xx. `pgCode` surfaces a
    // SQLSTATE such as #149's 25P02.
    Sentry_captureException(err, {
      tags: { feature: "auth-callback", path: "invite-redemption" },
      extra: { inviteCode: invite, userId },
    });
    log.warn("invite redemption failed", {
      inviteCode: invite,
      userId,
      error: err instanceof Error ? err.message : String(err),
      pgCode: err instanceof Error ? (err as Error & { code?: string }).code : undefined,
    });
    await log.flush();
    return redirect("/signin?error=profile_error");
  }

  // The multi-use path is one statement, so only the transaction needs the alarm.
  if (!result.multiUse) await alarmIfRedemptionLost(invite, userId);

  // Outside the transaction, so a failure can't undo the redemption.
  if (result.wasNewProfile) await tryAutoSubscribe(userId);
  return redirect(nextPath);
}

// Single-use: the profile insert and the redemption land together. The profile
// must exist first (redeemed_by references it); an invite spent since the
// signup check rolls both back. The guarded UPDATE's row lock gives concurrent
// redeemers exactly one winner.
const redeemSingleUse = (params: {
  code: string;
  userId: string;
  displayName: string | null;
}): Promise<{ wasNewProfile: boolean }> =>
  db.transaction(async (tx) => {
    const { code, userId, displayName } = params;
    // `xmax = 0` marks a true insert, so an existing member redeeming a later
    // invite isn't auto-subscribed again.
    const inserted = await tx
      .insert(profiles)
      .values({ id: userId, displayName })
      .onConflictDoUpdate({
        target: profiles.id,
        set: {
          displayName: sql`coalesce(${profiles.displayName}, excluded.display_name)`,
        },
      })
      .returning({ id: profiles.id, created: sql<boolean>`xmax = 0` });

    const wasNewProfile = inserted[0]?.created === true;

    const rows = await tx
      .update(invites)
      .set({ redeemedBy: userId, redeemedAt: sql`now()` })
      .where(and(eq(invites.code, code), eq(invites.multiUse, false), isActiveInvite))
      .returning({
        inviteId: invites.id,
        inviterId: invites.createdBy,
        relationValue: invites.relationValue,
      });

    if (rows.length === 0) throw new InviteInvalid();

    const { inviteId, inviterId, relationValue } = rows[0];

    await tx.update(profiles).set({ referredBy: inviterId, referredByInvite: inviteId }).where(eq(profiles.id, userId));

    // The invite's relation and hints become relations rows in the same
    // transaction, so a failure rolls back the redemption too.
    await materializeInviteRelations(tx, {
      inviteId,
      inviterId,
      redeemerId: userId,
      relationValue,
    });

    return { wasNewProfile };
  });

// #149 alarm: the pooler can report success while a transaction's writes
// vanish, which no catch sees. A post-commit read checks the redemption
// persisted. Alarm only, since the session is valid either way.
const alarmIfRedemptionLost = async (code: string, userId: string): Promise<void> => {
  const [readBack] = await db.select({ redeemedBy: invites.redeemedBy }).from(invites).where(eq(invites.code, code));
  if (readBack?.redeemedBy === userId) return;
  Sentry_captureMessage("invite redemption lost after commit (#149-class silent discard)", {
    level: "error",
    tags: { feature: "auth-callback", path: "invite-redemption-readback" },
    extra: { inviteCode: code, userId, redeemedBy: readBack?.redeemedBy ?? null },
  });
  log.error("invite redemption read-back mismatch", {
    inviteCode: code,
    userId,
    redeemedBy: readBack?.redeemedBy ?? null,
  });
  await log.flush();
};

class InviteInvalid extends Error {}
