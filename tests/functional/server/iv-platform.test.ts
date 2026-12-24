import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

vi.mock(import("@/server/iv/access"), { spy: true });

import type { IVPortalOverview } from "@/lib/iv/types";
import { INTENTIONAL_VENTURES_FEATURE } from "@/lib/program-features";
import app from "@/server/api";
import { db } from "@/server/db";
import { listIVPrograms } from "@/server/iv/access";
import { deleteProgram } from "@/server/programs";
import {
  ivDecisions,
  ivDocuments,
  ivEntities,
  ivEntityMembers,
  ivProfileExtensions,
  ivTransactions,
  profilePrograms,
  programFeatures,
} from "@/server/schema";

import { authAs, cleanup, createProgram, createUser, uniqueSlug } from "./helpers";
import { createIVProgram, resetIVProgram } from "./iv-helpers";

describe("Intentional Ventures (IV) platform API", () => {
  let ivAdminUser: string;
  let ivMemberUser: string;
  let nonParticipantUser: string;
  let ivProgramId: string;

  beforeEach(async () => {
    ivAdminUser = await createUser({ displayName: "IV Admin" });
    ivMemberUser = await createUser({ displayName: "IV Member" });
    nonParticipantUser = await createUser({ displayName: "IS Member" });

    ivProgramId = (await createIVProgram("Intentional Ventures Test")).id;

    await db.insert(profilePrograms).values([
      { profileId: ivAdminUser, programId: ivProgramId },
      { profileId: ivMemberUser, programId: ivProgramId },
    ]);

    await db.insert(ivProfileExtensions).values({
      profileId: ivAdminUser,
      programId: ivProgramId,
      ivRole: "admin",
    });
  });

  afterEach(async () => {
    resetIVProgram();
    await cleanup();
  });

  it("grants IS Web non-participants is_web_public access and blocks /api/iv/treasury with 403", async () => {
    const webSlug = uniqueSlug("web-venture");
    const internalSlug = uniqueSlug("iv-venture");

    await db.insert(ivEntities).values([
      {
        programId: ivProgramId,
        entityType: "venture",
        slug: webSlug,
        title: "Open IS Venture",
        stage: "active",
        visibleTo: ["web"],
      },
      {
        programId: ivProgramId,
        entityType: "venture",
        slug: internalSlug,
        title: "IV Only Venture",
        stage: "proposal",
        visibleTo: [`program:${ivProgramId}`],
      },
    ]);

    authAs(nonParticipantUser);

    const portalRes = await app.request("/api/iv/portal");
    expect(portalRes.status).toBe(200);
    const portal = (await portalRes.json()) as { viewer: { tier: string; isParticipant: boolean } };
    expect(portal.viewer.tier).toBe("is_member");
    expect(portal.viewer.isParticipant).toBe(false);

    const listRes = await app.request("/api/iv/entities?type=venture");
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { entities: Array<{ slug: string }> };
    expect(listBody.entities.map((e) => e.slug)).toContain(webSlug);
    expect(listBody.entities.map((e) => e.slug)).not.toContain(internalSlug);

    const treasuryRes = await app.request("/api/iv/treasury");
    expect(treasuryRes.status).toBe(403);
  });

  it("gives a member outside the program no figures, spaces or dashboard", async () => {
    await db.insert(ivEntities).values({
      programId: ivProgramId,
      entityType: "fund",
      slug: uniqueSlug("open-fund"),
      title: "Open Fund",
      stage: "active",
      visibleTo: ["web"],
      metadata: { totalCommitted: 5000 },
    });
    const portalFor = async (userId: string) => {
      authAs(userId);
      return (await (await app.request("/api/iv/portal")).json()) as IVPortalOverview;
    };
    expect((await portalFor(ivMemberUser)).stats).toMatchObject({
      activeMembers: 2,
      fundsCount: 1,
      totalCommitted: 5000,
    });

    const outside = await portalFor(nonParticipantUser);
    expect(Object.values(outside.stats).every((n) => n === 0)).toBe(true);
    expect(outside.myEntities).toEqual([]);
    // The page still needs the program's slug, to link to it.
    expect(outside.viewer.programSlug).toMatch(/^iv/);
  });

  it("enforces entity_restricted Learning Commons ACLs for IV participants and admins", async () => {
    const [fundA] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "fund",
        slug: uniqueSlug("fund-a"),
        title: "Fund A",
        stage: "active",
        visibleTo: [`program:${ivProgramId}`],
      })
      .returning({ id: ivEntities.id });

    await db.insert(ivDocuments).values([
      {
        programId: ivProgramId,
        slug: uniqueSlug("restricted-doc"),
        title: "Fund A Restricted Memo",
        docType: "note",
        markdownContent: "Confidential allocation criteria",
        visibleTo: [`entity:${fundA.id}`],
      },
      {
        programId: ivProgramId,
        slug: uniqueSlug("shared-doc"),
        title: "IV Shared Playbook",
        docType: "note",
        markdownContent: "Open to all IVers",
        visibleTo: [`program:${ivProgramId}`],
      },
    ]);

    // Participant who is NOT a member of Fund A sees shared doc, not restricted memo.
    authAs(ivMemberUser);
    const beforeJoin = (await (await app.request("/api/iv/commons")).json()) as {
      documents: Array<{ title: string }>;
    };
    expect(beforeJoin.documents.map((d) => d.title)).toContain("IV Shared Playbook");
    expect(beforeJoin.documents.map((d) => d.title)).not.toContain("Fund A Restricted Memo");

    // Adding participant to Fund A unlocks the restricted memo.
    await db.insert(ivEntityMembers).values({
      entityId: fundA.id,
      profileId: ivMemberUser,
      role: "member",
    });

    const afterJoin = (await (await app.request("/api/iv/commons?q=Confidential")).json()) as {
      documents: Array<{ title: string }>;
    };
    expect(afterJoin.documents.map((d) => d.title)).toEqual(["Fund A Restricted Memo"]);

    // IV Admin can inspect restricted docs and treasury.
    authAs(ivAdminUser);
    const adminDocs = (await (await app.request("/api/iv/commons")).json()) as {
      documents: Array<{ title: string }>;
    };
    expect(adminDocs.documents.map((d) => d.title)).toContain("Fund A Restricted Memo");
    expect((await app.request("/api/iv/treasury")).status).toBe(200);
  });

  it("cascades IV program deletion across iv_* tables", async () => {
    const [entity] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "fund",
        slug: uniqueSlug("cascade-fund"),
        title: "Cascade Fund",
      })
      .returning({ id: ivEntities.id });

    await db.insert(ivDecisions).values({
      programId: ivProgramId,
      summary: "Cascade Decision",
    });
    await db.insert(ivTransactions).values({
      programId: ivProgramId,
      transactionType: "inflow_donation",
      isPhysicalMovement: true,
      amount: "100.00",
      targetEntityId: entity.id,
    });

    expect(await deleteProgram(ivProgramId)).toEqual({ error: "has_participants" });
    await db.update(profilePrograms).set({ leftAt: new Date() }).where(eq(profilePrograms.programId, ivProgramId));
    expect(await deleteProgram(ivProgramId)).toEqual({ ok: true });
    expect(await db.select().from(ivEntities).where(eq(ivEntities.programId, ivProgramId))).toEqual([]);
    expect(await db.select().from(ivDecisions).where(eq(ivDecisions.programId, ivProgramId))).toEqual([]);
    expect(await db.select().from(ivTransactions).where(eq(ivTransactions.programId, ivProgramId))).toEqual([]);
    expect(await db.select().from(ivProfileExtensions).where(eq(ivProfileExtensions.programId, ivProgramId))).toEqual(
      [],
    );
  });
});

describe("listIVPrograms", () => {
  afterEach(cleanup);

  it("lists active programs with the IV feature attached, and no others", async () => {
    const attach = (programId: string) =>
      db.insert(programFeatures).values({ programId, featureKey: INTENTIONAL_VENTURES_FEATURE });
    const active = await createProgram({ name: "IV active" });
    const archived = await createProgram({ name: "IV archived", archivedAt: new Date() });
    const detached = await createProgram({ name: "IV detached" });
    await attach(active);
    await attach(archived);

    const ids = (await listIVPrograms()).map((p) => p.id);
    expect(ids).toContain(active);
    expect(ids).not.toContain(archived);
    expect(ids).not.toContain(detached);
  });
});

describe("attaching the IV feature, which one program may have", () => {
  type Listed = { features: Array<{ key: string; attached: boolean }> };
  let admin: string;

  beforeEach(async () => {
    admin = await createUser({ displayName: "Site Admin", isAdmin: true });
  });

  afterEach(cleanup);

  const featuresUrl = (id: string) => `/api/admin/programs/${id}/features`;
  const ivOn = async (id: string) =>
    ((await (await app.request(featuresUrl(id))).json()) as Listed).features.find(
      (f) => f.key === INTENTIONAL_VENTURES_FEATURE,
    )?.attached;
  const put = async (id: string) =>
    (await app.request(`${featuresUrl(id)}/${INTENTIONAL_VENTURES_FEATURE}`, { method: "PUT" })).status;
  const hold = async (archivedAt: Date | null) => {
    const id = await createProgram({ name: "Holder", archivedAt });
    await db.insert(programFeatures).values({ programId: id, featureKey: INTENTIONAL_VENTURES_FEATURE });
    return id;
  };

  it("hides it from other programs and refuses to attach it to them", async () => {
    const holder = await hold(null);
    const other = await createProgram({ name: "Other" });
    authAs(admin);

    expect(await ivOn(holder)).toBe(true);
    expect(await ivOn(other)).toBeUndefined();
    expect(await put(other)).toBe(409);
    expect(await db.select().from(programFeatures).where(eq(programFeatures.programId, other))).toEqual([]);
    // Attaching it again where it already is stays a no-op.
    expect(await put(holder)).toBe(200);
  });

  it("counts an archived holder", async () => {
    await hold(new Date());
    const other = await createProgram({ name: "Other" });
    authAs(admin);

    expect(await ivOn(other)).toBeUndefined();
    expect(await put(other)).toBe(409);
  });
});
