import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import app from "@/server/api";
import { db } from "@/server/db";
import { inviteHints, invites } from "@/server/schema";

import { authAs, cleanup, createUser } from "./helpers";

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
  const seedInvite = async (opts: { note?: string; redeemedBy?: string; redeemedAt?: Date } = {}): Promise<string> => {
    const id = randomUUID();
    await db.insert(invites).values({
      id,
      code: `inv-${id.slice(0, 12)}`,
      createdBy: creator,
      note: opts.note ?? "Bringing a friend in",
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      redeemedBy: opts.redeemedBy ?? null,
      redeemedAt: opts.redeemedAt ?? null,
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
  });
});
