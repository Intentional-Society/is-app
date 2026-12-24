import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

// Undoes the suite-wide mock in setup.ts.
vi.unmock("@sentry/nextjs");

import app from "@/server/api";

import { authAs, cleanup, createUser } from "./helpers";

// Runs against the real Sentry SDK. Tests never load src/instrumentation.ts,
// so no client exists: the same state the probe is built to detect in
// production.
describe("GET /api/admin/sentry-check", () => {
  let adminId: string;
  let memberId: string;

  beforeEach(async () => {
    adminId = await createUser({ isAdmin: true });
    memberId = await createUser();
  });

  afterEach(cleanup);

  it("is hidden from non-admins", async () => {
    authAs(memberId);
    const res = await app.request("/api/admin/sentry-check?send=1");
    expect(res.status).toBe(404);
  });

  it("reports an uninitialized SDK, and ?send=1 reports a failed flush without throwing", async () => {
    authAs(adminId);
    const res = await app.request("/api/admin/sentry-check?send=1");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ clientInitialized: false, enabled: null, dsnHost: null });
    expect(body.test).toEqual({ eventId: expect.any(String), flushed: false });
  });
});
