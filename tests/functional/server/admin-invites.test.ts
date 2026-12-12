import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import app from "@/server/api";
import { db } from "@/server/db";
import { inviteHints, invites, profiles } from "@/server/schema";

import { authAs, cleanup, createUser, jsonInit } from "./helpers";

type AdminInvite = {
  id: string;
  code: string;
  note: string;
  status: string;
  creatorName: string | null;
  redeemerName: string | null;
};

describe("Admin invites API", () => {
  let admin: string;
  let nonAdmin: string;
  let creator: string;
  let redeemer: string;

  // cleanup() deletes the creator's invites, and their hints cascade.
  const seedInvite = async (
    opts: { note?: string; redeemedBy?: string; redeemedAt?: Date; multiUse?: boolean } = {},
  ): Promise<string> => {
    const id = randomUUID();
    await db.insert(invites).values({
      id,
      code: `inv-${id.slice(0, 12)}`,
      createdBy: creator,
      note: opts.note ?? "Bringing a friend in",
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      redeemedBy: opts.redeemedBy ?? null,
      redeemedAt: opts.redeemedAt ?? null,
      multiUse: opts.multiUse ?? false,
    });
    return id;
  };
  const inviteRows = (id: string) => db.select().from(invites).where(eq(invites.id, id));

  beforeEach(async () => {
    admin = await createUser({ isAdmin: true });
    nonAdmin = await createUser();
    creator = await createUser({ displayName: "Casey Creator" });
    redeemer = await createUser({ displayName: "Riley Redeemer" });
  });

  afterEach(cleanup);

  describe("GET /api/admin/invites", () => {
    it("lists invites with note, status, code and resolved creator/redeemer names", async () => {
      const activeId = await seedInvite({ note: "Active one" });
      const redeemedId = await seedInvite({ note: "Redeemed one", redeemedBy: redeemer, redeemedAt: new Date() });

      authAs(admin);
      const res = await app.request("/api/admin/invites");
      expect(res.status).toBe(200);

      const body = (await res.json()) as { invites: AdminInvite[] };

      const active = body.invites.find((i) => i.id === activeId);
      expect(active).toMatchObject({ note: "Active one", status: "active", creatorName: "Casey Creator" });
      expect(active?.redeemerName).toBeNull();
      expect(active?.code).toBeTruthy();

      expect(body.invites.find((i) => i.id === redeemedId)).toMatchObject({
        status: "redeemed",
        creatorName: "Casey Creator",
        redeemerName: "Riley Redeemer",
      });
    });

    it("returns 404 for a non-admin", async () => {
      authAs(nonAdmin);
      expect((await app.request("/api/admin/invites")).status).toBe(404);
    });
  });

  describe("DELETE /api/admin/invites/:id", () => {
    const del = (id: string) => app.request(`/api/admin/invites/${id}`, { method: "DELETE" });

    it("hard-deletes an invite and cascades its hints", async () => {
      const id = await seedInvite();
      await db.insert(inviteHints).values({ inviteId: id, relateeId: redeemer });

      authAs(admin);
      expect((await del(id)).status).toBe(200);
      expect(await inviteRows(id)).toHaveLength(0);
      expect(await db.select().from(inviteHints).where(eq(inviteHints.inviteId, id))).toHaveLength(0);
    });

    it("returns 404 for a non-existent invite", async () => {
      authAs(admin);
      expect((await del(randomUUID())).status).toBe(404);
    });

    it("returns 400 for a non-UUID id", async () => {
      authAs(admin);
      expect((await del("not-a-uuid")).status).toBe(400);
    });

    it("returns 404 for a non-admin and leaves the invite intact", async () => {
      const id = await seedInvite();
      authAs(nonAdmin);
      expect((await del(id)).status).toBe(404);
      expect(await inviteRows(id)).toHaveLength(1);
    });

    it("refuses a redeemed single-use invite with 409", async () => {
      const id = await seedInvite({ redeemedBy: redeemer, redeemedAt: new Date() });
      authAs(admin);
      const res = await del(id);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "in_use" });
      expect(await inviteRows(id)).toHaveLength(1);
    });

    it("refuses a used multi-use invite with 409, and the database backs it", async () => {
      const id = await seedInvite({ multiUse: true });
      await db.update(profiles).set({ referredByInvite: id }).where(eq(profiles.id, redeemer));

      authAs(admin);
      expect((await del(id)).status).toBe(409);
      await expect(db.delete(invites).where(eq(invites.id, id))).rejects.toThrow();
      expect(await inviteRows(id)).toHaveLength(1);
    });

    it("answers 409 when a redemption lands between the checks and the delete", async () => {
      const id = await seedInvite();
      // The RESTRICT key's refusal, as postgres.js surfaces it through Drizzle.
      const fkViolation = Object.assign(new Error("Failed query"), { cause: { code: "23503" } });
      const spy = vi
        .spyOn(db, "delete")
        .mockImplementationOnce(() => ({ where: () => ({ returning: () => Promise.reject(fkViolation) }) }) as never);

      authAs(admin);
      const res = await del(id);
      spy.mockRestore();
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "in_use" });
    });

    it("deletes an unused multi-use invite", async () => {
      const id = await seedInvite({ multiUse: true });
      authAs(admin);
      expect((await del(id)).status).toBe(200);
      expect(await inviteRows(id)).toHaveLength(0);
    });
  });

  describe("POST /api/admin/invites (multi-use)", () => {
    const post = (body: unknown) => app.request("/api/admin/invites", jsonInit("POST", body));
    const inAWeek = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    it("creates a multi-use invite with the given expiry", async () => {
      const expiresAt = inAWeek();
      authAs(admin);
      const res = await post({ note: "Friends at the convening", expiresAt });
      expect(res.status).toBe(201);
      const body = (await res.json()) as { code: string; note: string; expiresAt: string };
      expect(body.code).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
      expect(new Date(body.expiresAt).toISOString()).toBe(expiresAt);

      const [row] = await db.select().from(invites).where(eq(invites.code, body.code));
      expect(row).toMatchObject({ multiUse: true, createdBy: admin, note: "Friends at the convening" });
    });

    it("allows a far-off expiry", async () => {
      authAs(admin);
      const expiresAt = new Date(Date.now() + 5 * 365 * 24 * 60 * 60 * 1000).toISOString();
      expect((await post({ note: "A long-lived link", expiresAt })).status).toBe(201);
    });

    it.each([
      ["a missing expiresAt", { note: "Friends at the convening" }],
      ["a past expiresAt", { note: "Friends at the convening", expiresAt: new Date(Date.now() - 1000).toISOString() }],
      ["an unparseable expiresAt", { note: "Friends at the convening", expiresAt: "next week" }],
      ["a short note", { note: "hi", expiresAt: inAWeek() }],
      ["a relationValue", { note: "Friends at the convening", expiresAt: inAWeek(), relationValue: 3 }],
      ["hints", { note: "Friends at the convening", expiresAt: inAWeek(), hints: [] }],
    ])("rejects %s with 400", async (_label, body) => {
      authAs(admin);
      expect((await post(body)).status).toBe(400);
    });

    it("returns 404 for a non-admin", async () => {
      authAs(nonAdmin);
      expect((await post({ note: "Friends at the convening", expiresAt: inAWeek() })).status).toBe(404);
    });
  });

  describe("GET /api/admin/invites (multi-use)", () => {
    it("lists a multi-use invite as active with the names of members who used it", async () => {
      const id = await seedInvite({ note: "Convening", multiUse: true });
      await db.update(profiles).set({ referredByInvite: id }).where(eq(profiles.id, redeemer));

      authAs(admin);
      const body = (await (await app.request("/api/admin/invites")).json()) as {
        invites: (AdminInvite & { multiUse: boolean; referredNames: (string | null)[] })[];
      };
      expect(body.invites.find((i) => i.id === id)).toMatchObject({
        multiUse: true,
        status: "active",
        referredNames: ["Riley Redeemer"],
      });
    });
  });
});
