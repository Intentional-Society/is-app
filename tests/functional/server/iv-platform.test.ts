import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const activeProgramRef: { current: { id: string; slug: string; name: string } | null } = {
  current: null,
};

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

vi.mock(import("@/server/iv/access"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    resolveIVProgram: vi.fn(async () => activeProgramRef.current ?? actual.resolveIVProgram()),
  };
});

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
  ivSessions,
  ivTransactions,
  profilePrograms,
  programFeatures,
} from "@/server/schema";

import { authAs, cleanup, createProgram, createUser } from "./helpers";

describe("Intentional Ventures (IV) platform API", () => {
  let ivAdminUser: string;
  let ivMemberUser: string;
  let nonParticipantUser: string;
  let ivProgramId: string;

  const uniqueSlug = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

  beforeEach(async () => {
    ivAdminUser = await createUser({ displayName: "IV Admin" });
    ivMemberUser = await createUser({ displayName: "IV Member" });
    nonParticipantUser = await createUser({ displayName: "IS Member" });

    const ivProgramSlug = uniqueSlug("intentional-ventures");
    ivProgramId = await createProgram({
      slug: ivProgramSlug,
      name: "Intentional Ventures Test",
    });
    activeProgramRef.current = {
      id: ivProgramId,
      slug: ivProgramSlug,
      name: "Intentional Ventures Test",
    };

    await db.insert(programFeatures).values({
      programId: ivProgramId,
      featureKey: INTENTIONAL_VENTURES_FEATURE,
    });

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
    activeProgramRef.current = null;
    await cleanup();
  });

  it("exposes only public entities and stories on /api/iv/public without auth", async () => {
    const pubSlug = uniqueSlug("pub-fund");
    const internalSlug = uniqueSlug("int-fund");

    await db.insert(ivEntities).values([
      {
        programId: ivProgramId,
        entityType: "fund",
        slug: pubSlug,
        title: "Public Story Fund",
        stage: "active",
        visibility: "public",
      },
      {
        programId: ivProgramId,
        entityType: "fund",
        slug: internalSlug,
        title: "Secret Internal Fund",
        stage: "proposal",
        visibility: "iv_internal",
      },
      {
        programId: ivProgramId,
        entityType: "venture",
        slug: uniqueSlug("is-web-venture"),
        title: "IS Web Public Venture",
        stage: "active",
        visibility: "is_web_public",
      },
    ]);

    await db.insert(ivDocuments).values([
      {
        programId: ivProgramId,
        slug: uniqueSlug("pub-story"),
        title: "Public Learning Story",
        docType: "story",
        markdownContent: "Open story",
        visibility: "public",
      },
      {
        programId: ivProgramId,
        slug: uniqueSlug("internal-doc"),
        title: "Internal Minutes",
        docType: "meeting_summary",
        markdownContent: "Internal only",
        visibility: "iv_internal",
      },
    ]);

    authAs(null);
    const res = await app.request("/api/iv/public");
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      configured: boolean;
      featuredEntities: Array<{ slug: string }>;
      featuredStories: Array<{ title: string }>;
    };

    expect(body.configured).toBe(true);
    expect(body.featuredEntities.map((e) => e.slug)).toContain(pubSlug);
    expect(body.featuredEntities.map((e) => e.slug)).not.toContain(internalSlug);
    expect(body.featuredStories.map((s) => s.title)).toContain("Public Learning Story");
    expect(body.featuredStories.map((s) => s.title)).not.toContain("Internal Minutes");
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
        visibility: "is_web_public",
      },
      {
        programId: ivProgramId,
        entityType: "venture",
        slug: internalSlug,
        title: "IV Only Venture",
        stage: "proposal",
        visibility: "iv_internal",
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

  it("enforces entity_restricted Learning Commons ACLs for IV participants and admins", async () => {
    const [fundA] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "fund",
        slug: uniqueSlug("fund-a"),
        title: "Fund A",
        stage: "active",
        visibility: "iv_internal",
      })
      .returning({ id: ivEntities.id });

    await db.insert(ivDocuments).values([
      {
        programId: ivProgramId,
        slug: uniqueSlug("restricted-doc"),
        title: "Fund A Restricted Memo",
        docType: "note",
        markdownContent: "Confidential allocation criteria",
        visibility: "entity_restricted",
        allowedEntityIds: [fundA.id],
      },
      {
        programId: ivProgramId,
        slug: uniqueSlug("shared-doc"),
        title: "IV Shared Playbook",
        docType: "note",
        markdownContent: "Open to all IVers",
        visibility: "iv_internal",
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

    await db.insert(ivSessions).values({
      programId: ivProgramId,
      title: "Cascade Session",
      startsAt: new Date(),
    });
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
    expect(await db.select().from(ivSessions).where(eq(ivSessions.programId, ivProgramId))).toEqual([]);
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
