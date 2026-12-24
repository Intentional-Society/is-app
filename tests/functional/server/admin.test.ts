import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import app from "@/server/api";
import { db } from "@/server/db";
import { profiles, relations } from "@/server/schema";

import { authAs, cleanup, createUser, jsonInit } from "./helpers";

afterEach(cleanup);

describe("GET /api/admin/appsettings", () => {
  let admin: string;
  let nonAdmin: string;

  beforeEach(async () => {
    admin = await createUser({ isAdmin: true });
    nonAdmin = await createUser();
  });

  it("returns settings for an admin", async () => {
    authAs(admin);
    const res = await app.request("/api/admin/appsettings");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ appSettings: {} });
  });

  it("returns 404 for an authenticated non-admin", async () => {
    authAs(nonAdmin);
    const res = await app.request("/api/admin/appsettings");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("returns 401 when no session is present", async () => {
    authAs(null);
    const res = await app.request("/api/admin/appsettings");
    expect(res.status).toBe(401);
  });
});

describe("GET /api/admin/hints", () => {
  let admin: string;
  let nonAdmin: string;
  let other: string;

  beforeEach(async () => {
    admin = await createUser({ isAdmin: true, displayName: "Alex Admin" });
    nonAdmin = await createUser({ displayName: "Nora NonAdmin" });
    other = await createUser({ displayName: "Otto Other" });
  });

  it("returns pending hints with relator, relatee, and hintedBy enriched", async () => {
    await db.insert(relations).values({
      relatorId: nonAdmin,
      relateeId: other,
      value: null,
      isHint: true,
      hintedBy: admin,
    });

    authAs(admin);
    const res = await app.request("/api/admin/hints");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      hints: Array<{ relator: { id: string }; relatee: { id: string }; hintedBy: { id: string } | null }>;
    };
    // The endpoint lists every pending hint in the DB, so other rows
    // (from parallel test files or stale local-dev state) may appear.
    // Filter to this test's seeded UUIDs before asserting.
    const own = body.hints.filter((h) => h.relator.id === nonAdmin && h.relatee.id === other);
    expect(own).toHaveLength(1);
    expect(own[0].hintedBy?.id).toBe(admin);
  });

  it("does not return confirmed (non-hint) rows", async () => {
    await db.insert(relations).values({
      relatorId: nonAdmin,
      relateeId: other,
      value: 3,
      isHint: false,
    });

    authAs(admin);
    const res = await app.request("/api/admin/hints");
    const body = (await res.json()) as { hints: Array<{ relator: { id: string }; relatee: { id: string } }> };
    // Same global-scope caveat: just assert the row this test inserted
    // is not surfaced, rather than asserting the whole list is empty.
    expect(body.hints.find((h) => h.relator.id === nonAdmin && h.relatee.id === other)).toBeUndefined();
  });

  it("returns 404 for non-admins", async () => {
    authAs(nonAdmin);
    const res = await app.request("/api/admin/hints");
    expect(res.status).toBe(404);
  });
});

describe("PATCH /api/admin/profiles/:id", () => {
  let admin: string;
  let nonAdmin: string;
  let target: string;

  beforeEach(async () => {
    admin = await createUser({ isAdmin: true });
    nonAdmin = await createUser();
    target = await createUser({ displayName: "Target" });
  });

  const patch = (id: string, body: unknown) => app.request(`/api/admin/profiles/${id}`, jsonInit("PATCH", body));
  const isHidden = async () =>
    (await db.select({ hidden: profiles.hidden }).from(profiles).where(eq(profiles.id, target)))[0].hidden;

  it("hides and unhides a profile when called by an admin", async () => {
    authAs(admin);
    expect((await patch(target, { hidden: true })).status).toBe(200);
    expect(await isHidden()).toBe(true);

    expect((await patch(target, { hidden: false })).status).toBe(200);
    expect(await isHidden()).toBe(false);
  });

  it("returns 400 when body is not { hidden: boolean }", async () => {
    authAs(admin);
    expect((await patch(target, { hidden: "true" })).status).toBe(400);
  });

  it("returns 404 for non-admins", async () => {
    authAs(nonAdmin);
    expect((await patch(target, { hidden: true })).status).toBe(404);
  });

  it("returns 404 for a non-existent profile id", async () => {
    authAs(admin);
    expect((await patch(randomUUID(), { hidden: true })).status).toBe(404);
  });
});

describe("GET /api/admin/profiles/hidden", () => {
  let admin: string;
  let nonAdmin: string;
  let hidden: string;

  beforeEach(async () => {
    admin = await createUser({ isAdmin: true });
    nonAdmin = await createUser();
    hidden = await createUser({ displayName: "Hidden Test", hidden: true });
  });

  it("returns the hidden profile for admins", async () => {
    authAs(admin);
    const res = await app.request("/api/admin/profiles/hidden");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { members: Array<{ id: string }> };
    expect(body.members.find((m) => m.id === hidden)).toBeDefined();
  });

  it("returns 404 for non-admins", async () => {
    authAs(nonAdmin);
    const res = await app.request("/api/admin/profiles/hidden");
    expect(res.status).toBe(404);
  });
});

describe("PATCH /api/admin/members/:id/admin", () => {
  const setAdmin = (id: string, isAdmin: unknown) =>
    app.request(`/api/admin/members/${id}/admin`, jsonInit("PATCH", { isAdmin }));
  const isAdminNow = async (id: string) =>
    (await db.select({ isAdmin: profiles.isAdmin }).from(profiles).where(eq(profiles.id, id)))[0].isAdmin;

  it("grants and removes admin access", async () => {
    const [admin, member] = [await createUser({ isAdmin: true }), await createUser()];
    authAs(admin);
    expect((await setAdmin(member, true)).status).toBe(200);
    expect(await isAdminNow(member)).toBe(true);
    expect((await setAdmin(member, false)).status).toBe(200);
    expect(await isAdminNow(member)).toBe(false);
  });

  it("won't let an admin remove their own access", async () => {
    const admin = await createUser({ isAdmin: true });
    authAs(admin);
    const res = await setAdmin(admin, false);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "self_demotion" });
    expect(await isAdminNow(admin)).toBe(true);
  });

  it("is a 404 for an unknown member, and for a caller who isn't an admin", async () => {
    const [admin, member] = [await createUser({ isAdmin: true }), await createUser()];
    authAs(admin);
    expect((await setAdmin(randomUUID(), true)).status).toBe(404);
    authAs(member);
    expect((await setAdmin(member, true)).status).toBe(404);
    expect(await isAdminNow(member)).toBe(false);
  });
});
