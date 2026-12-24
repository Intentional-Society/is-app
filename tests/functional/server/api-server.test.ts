import { expect, it, vi } from "vitest";

const incoming = vi.hoisted(() => new Headers());
const getUser = vi.hoisted(() => vi.fn(async () => ({ data: { user: null } })));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => incoming, cookies: async () => ({ getAll: () => [] }) }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser } }) }));

import { serverApiClient } from "@/lib/api-server";
import { encodeUser, SUPABASE_USER_HEADER } from "@/lib/supabase/server-user";

import { fakeUser } from "./helpers";

// Asking is a network call, and a page makes several API calls.
it("calls the API as the user the proxy found, without asking Supabase again", async () => {
  incoming.set(SUPABASE_USER_HEADER, encodeUser(fakeUser("00000000-0000-4000-8000-000000000001")));
  const res = await serverApiClient.api.hello.$get();
  expect(res.status).toBe(200);
  expect(getUser).not.toHaveBeenCalled();
});

it("falls back to the session cookie", async () => {
  incoming.delete(SUPABASE_USER_HEADER);
  const res = await serverApiClient.api.hello.$get();
  expect(res.status).toBe(401);
  expect(getUser).toHaveBeenCalledOnce();
});
