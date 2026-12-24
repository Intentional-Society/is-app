import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";

import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase/env";
import { decodeUser, SUPABASE_USER_HEADER } from "@/lib/supabase/server-user";

import { db } from "./db";
import { profiles } from "./schema";
import { E2E_EMAILS } from "./test-reset";

export type ApiVariables = { user: User };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

export const isAdmin = async (userId: string): Promise<boolean> => {
  const [row] = await db.select({ isAdmin: profiles.isAdmin }).from(profiles).where(eq(profiles.id, userId));
  return row?.isAdmin ?? false;
};

// The e2e accounts' passwords are Actions secrets that e2e.yml exposes to
// unreviewed branch code. e2e-admin is a real prod admin, so its admin powers
// are capped to the reads admin.spec.ts loads.
export const E2E_ADMIN_READS: readonly string[] = [
  "/api/admin/appsettings",
  "/api/admin/hints",
  "/api/admin/profiles/hidden",
  "/api/admin/programs",
];

// Keyed on the `e2e_account` app_metadata flag, which only the service role
// can write. A password holder can move the account off its testfake.local
// email ("Confirm email" is off), so the email match only covers accounts not
// yet flagged.
export const isE2EAccount = (user: User): boolean =>
  user.app_metadata?.e2e_account === true || (E2E_EMAILS as readonly string[]).includes(user.email ?? "");

// For /api/admin/* and the admin-only routes outside it, after requireAuth. 404, not 403, so the surface isn't
// advertised, as the /admin page does.
export const requireAdmin: MiddlewareHandler<{ Variables: ApiVariables }> = async (c, next) => {
  const user = c.get("user");
  if (isE2EAccount(user) && !(c.req.method === "GET" && E2E_ADMIN_READS.includes(c.req.path))) {
    return c.json({ error: "not_found" }, 404);
  }
  if (!(await isAdmin(user.id))) {
    return c.json({ error: "not_found" }, 404);
  }
  return next();
};

// Routes that bypass auth; auth-middleware.test.ts asserts nothing else is
// public. Strings match exactly; RegExps test c.req.path.
export const PUBLIC_PATHS: readonly (string | RegExp)[] = [
  // The update banner's probe, which signed-out tabs poll too.
  "/api/version",
  // Checked before a prospective member has a session.
  /^\/api\/invites\/[^/]+\/check$/,
  // Gated by the invite code.
  /^\/api\/invites\/[^/]+\/signup$/,
  // Gated by the CI token header.
  "/api/_test/reset",
  // Gated by the CRON_SECRET bearer.
  "/api/cron/buttondown-sync",
];

const isPublicPath = (path: string): boolean =>
  PUBLIC_PATHS.some((p) => (typeof p === "string" ? p === path : p.test(path)));

const parseCookieHeader = (header: string | null): { name: string; value: string }[] => {
  if (!header) return [];
  return header.split(";").map((pair) => {
    const [name, ...rest] = pair.trim().split("=");
    return { name, value: rest.join("=") };
  });
};

export const requireAuth: MiddlewareHandler<{ Variables: ApiVariables }> = async (c, next) => {
  if (isPublicPath(c.req.path)) {
    return next();
  }

  // The root proxy already authenticated, and strips a forged inbound value
  // before writing this header.
  let user = decodeUser(c.req.header(SUPABASE_USER_HEADER));

  if (!user) {
    // Callers that bypass the proxy, such as functional tests.
    const cookies = parseCookieHeader(c.req.raw.headers.get("cookie"));

    const supabase = createServerClient(supabaseUrl, supabasePublishableKey, {
      cookies: {
        getAll: () => cookies,
        setAll: () => {},
      },
    });

    const {
      data: { user: fetched },
    } = await supabase.auth.getUser();
    user = fetched;
  }

  if (!user) {
    return c.json({ error: "unauthenticated" }, 401);
  }

  c.set("user", user);
  return next();
};
