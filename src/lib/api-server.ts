import "server-only";

import { hc } from "hono/client";
import { headers as nextHeaders } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import type { Me } from "@/lib/api-types";
import { SUPABASE_USER_HEADER } from "@/lib/supabase/server-user";
import app, { type ApiRoutes } from "@/server/api";

// Calls the Hono app in-process as the caller. The origin is a placeholder;
// nothing goes over the network.
export const serverApiClient = hc<ApiRoutes>("http://server.local", {
  fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
    const incoming = await nextHeaders();
    const headers = new Headers(init?.headers);
    // The proxy's sign-in check, and the session for a request it didn't run on.
    for (const name of [SUPABASE_USER_HEADER, "cookie"]) {
      const value = incoming.get(name);
      if (value) headers.set(name, value);
    }
    return app.fetch(new Request(input, { ...init, headers }));
  },
});

// Once per render, however many callers. A 200 means authenticated.
export const loadMe = cache(async (): Promise<Me | null> => {
  const res = await serverApiClient.api.me.$get();
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`Failed to load /api/me: ${res.status}`);
  return res.json();
});

// Page-level auth gate. Use at the top of any Server Component that
// requires a signed-in user; redirects to /signin otherwise. Returns a
// non-null Me so the rest of the page can use the data without
// narrowing.
export const requireUser = async (): Promise<Me> => {
  const me = await loadMe();
  if (!me) redirect("/signin");
  return me;
};

// The gate for every page under /admin; returns the admin's profile. Anyone
// else signed in gets the generic 404, so the pages don't advertise themselves.
export const requireAdminUser = async (): Promise<NonNullable<Me["profile"]>> => {
  const { profile } = await requireUser();
  if (!profile?.isAdmin) notFound();
  return profile;
};
