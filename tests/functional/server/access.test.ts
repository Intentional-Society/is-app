import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

vi.mock(import("@/server/iv/access"), { spy: true });

import { audienceToKeys, eventVisibilityToKeys, isAccessKey, keysToAccess, parseAccessInput } from "@/lib/access";
import { canSee, resolveAccessKeys } from "@/server/access";
import app from "@/server/api";
import { db } from "@/server/db";
import {
  eventInvitees,
  events,
  ivDocuments,
  ivEntities,
  ivEntityMembers,
  ivEntityRelations,
  profilePrograms,
} from "@/server/schema";

import { authAs, cleanup, createProgram, createUser, jsonInit } from "./helpers";
import { createIVProgram, resetIVProgram } from "./iv-helpers";

const ID = "3f2b8c1e-9d4a-4e6b-8a7c-1b2c3d4e5f60";

describe("access keys (docs/design-access-control.md)", () => {
  it("accepts the fixed keys and kind:uuid keys only", () => {
    for (const key of ["public", "web", `profile:${ID}`, `program:${ID}`, `entity:${ID}`, `event:${ID}`]) {
      expect(isAccessKey(key)).toBe(true);
    }
    for (const key of ["", "everyone", `team:${ID}`, "entity:not-a-uuid", `entity:${ID}#owner`, `net2:${ID}`]) {
      expect(isAccessKey(key)).toBe(false);
    }
  });

  it("parses the access request field", () => {
    expect(parseAccessInput({ audience: "program" })).toEqual({ audience: "program" });
    expect(parseAccessInput({ audience: "entities", entityIds: [ID] })).toEqual({
      audience: "entities",
      entityIds: [ID],
    });
    expect(parseAccessInput({ audience: "iv_internal" })).toBeNull();
    expect(parseAccessInput({ audience: "entities", entityIds: ["nope"] })).toBeNull();
    expect(parseAccessInput("program")).toBeNull();
  });

  it("maps presets to keys and back", () => {
    const programId = randomUUID();
    for (const audience of ["public", "web", "program", "only_me"] as const) {
      expect(keysToAccess(audienceToKeys(audience, { programId, entityIds: [] }), programId)).toEqual({
        audience,
        entityIds: [],
      });
    }
    expect(keysToAccess(audienceToKeys("entities", { programId, entityIds: [ID, ID] }), programId)).toEqual({
      audience: "entities",
      entityIds: [ID],
    });
    expect(keysToAccess([`event:${ID}`], programId).audience).toBe("custom");
    expect(keysToAccess(["web", `entity:${ID}`], programId)).toEqual({ audience: "custom", entityIds: [ID] });
  });

  it("maps event tiers to keys", () => {
    const eventId = randomUUID();
    const programId = randomUUID();
    expect(eventVisibilityToKeys("invitees", { eventId, programId })).toEqual([`event:${eventId}`]);
    expect(eventVisibilityToKeys("program", { eventId, programId })).toEqual([
      `event:${eventId}`,
      `program:${programId}`,
    ]);
    expect(eventVisibilityToKeys("web", { eventId, programId })).toEqual(["web"]);
  });

  it("lets the creator and, when asked, IV admins past the list", () => {
    const viewer = { userId: ID, accessKeys: ["public", "web"], isIVAdmin: false };
    expect(canSee(viewer, { visibleTo: [], createdBy: ID }, { adminBypass: true })).toBe(true);
    expect(canSee(viewer, { visibleTo: [`entity:${ID}`], createdBy: null }, { adminBypass: true })).toBe(false);
    const admin = { ...viewer, userId: randomUUID(), isIVAdmin: true };
    expect(canSee(admin, { visibleTo: [`entity:${ID}`], createdBy: null }, { adminBypass: true })).toBe(true);
    expect(canSee(admin, { visibleTo: [`entity:${ID}`], createdBy: null }, { adminBypass: false })).toBe(false);
    // An empty list is the creator's alone, even for an IV admin.
    expect(canSee(admin, { visibleTo: [], createdBy: null }, { adminBypass: true })).toBe(false);
  });
});

describe("resolveAccessKeys", () => {
  let programId: string;
  let alice: string;
  let bob: string;

  const createEntity = async (title: string, entityType: "fund" | "venture" | "org" = "venture") =>
    (
      await db
        .insert(ivEntities)
        .values({ programId, entityType, slug: `${title}-${randomUUID().slice(0, 8)}`, title })
        .returning({ id: ivEntities.id })
    )[0].id;

  beforeEach(async () => {
    programId = await createProgram({ slug: `access-${randomUUID().slice(0, 8)}`, name: "Access Test" });
    alice = await createUser({ displayName: "Alice" });
    bob = await createUser({ displayName: "Bob" });
    await db.insert(profilePrograms).values({ profileId: alice, programId });
  });

  afterEach(async () => {
    await cleanup();
  });

  it("gives a signed-out viewer the public key only", async () => {
    expect(await resolveAccessKeys(null)).toEqual(["public"]);
  });

  it("follows membership through groups, programs and cycles, and nothing else", async () => {
    const fund = await createEntity("fund", "fund");
    const venture = await createEntity("venture");
    const org = await createEntity("org", "org");
    const funded = await createEntity("funded");
    await db.insert(ivEntityMembers).values([
      { entityId: fund, profileId: alice, role: "owner" },
      // The fund is a member of the venture, and the venture of the fund: a cycle.
      { entityId: venture, memberEntityId: fund },
      { entityId: fund, memberEntityId: venture },
      // The program's participants are members of the org.
      { entityId: org, memberProgramId: programId },
    ]);
    // A business relation grants nothing.
    await db
      .insert(ivEntityRelations)
      .values({ sourceEntityId: funded, targetEntityId: fund, relationType: "funded_by" });

    const keys = await resolveAccessKeys(alice);
    expect(keys).toEqual(
      expect.arrayContaining([
        "public",
        "web",
        `profile:${alice}`,
        `program:${programId}`,
        `entity:${fund}`,
        `entity:${venture}`,
        `entity:${org}`,
      ]),
    );
    expect(keys).not.toContain(`entity:${funded}`);

    const bobKeys = await resolveAccessKeys(bob);
    expect(bobKeys).toEqual(["public", "web", `profile:${bob}`]);
  });

  it("drops archived entities and everything reached only through them", async () => {
    const fund = await createEntity("fund", "fund");
    const venture = await createEntity("venture");
    const project = await createEntity("project");
    await db.insert(ivEntityMembers).values([
      { entityId: venture, profileId: alice },
      { entityId: project, memberEntityId: venture },
      { entityId: fund, profileId: alice },
    ]);
    expect(await resolveAccessKeys(alice)).toEqual(
      expect.arrayContaining([`entity:${venture}`, `entity:${project}`, `entity:${fund}`]),
    );

    await db.update(ivEntities).set({ archivedAt: new Date() }).where(eq(ivEntities.id, venture));
    const keys = await resolveAccessKeys(alice);
    expect(keys).toContain(`entity:${fund}`);
    expect(keys).not.toContain(`entity:${venture}`);
    expect(keys).not.toContain(`entity:${project}`);
  });

  it("counts current participation only, for programs, program members and event invites", async () => {
    const org = await createEntity("org", "org");
    await db.insert(ivEntityMembers).values({ entityId: org, memberProgramId: programId });
    const [event] = await db
      .insert(events)
      .values({
        programId,
        title: "Sync",
        startsAt: new Date("2026-06-01T15:00:00Z"),
        endsAt: new Date("2026-06-01T16:00:00Z"),
        timeZone: "UTC",
        visibility: "program",
      })
      .returning({ id: events.id });
    await db.insert(eventInvitees).values({ eventId: event.id, programId });

    expect(await resolveAccessKeys(alice)).toEqual(
      expect.arrayContaining([`program:${programId}`, `entity:${org}`, `event:${event.id}`]),
    );

    await db.update(profilePrograms).set({ leftAt: new Date() }).where(eq(profilePrograms.profileId, alice));
    expect(await resolveAccessKeys(alice)).toEqual(["public", "web", `profile:${alice}`]);
  });

  it("rejects a member row that names no member or itself", async () => {
    const venture = await createEntity("venture");
    await expect(db.insert(ivEntityMembers).values({ entityId: venture })).rejects.toThrow();
    await expect(db.insert(ivEntityMembers).values({ entityId: venture, memberEntityId: venture })).rejects.toThrow();
    await expect(
      db.insert(ivEntityMembers).values({ entityId: venture, memberProgramId: programId, role: "owner" }),
    ).rejects.toThrow();
  });
});

describe("IV visibility through nested membership", () => {
  let ivProgramId: string;
  let steward: string;
  let participant: string;
  let fund: string;
  let venture: string;

  beforeEach(async () => {
    steward = await createUser({ displayName: "Fund Steward" });
    participant = await createUser({ displayName: "Other Participant" });
    ivProgramId = (await createIVProgram("IV Access Test")).id;
    await db.insert(profilePrograms).values([
      { profileId: steward, programId: ivProgramId },
      { profileId: participant, programId: ivProgramId },
    ]);
    const program = [`program:${ivProgramId}`];
    [{ id: fund }, { id: venture }] = await db
      .insert(ivEntities)
      .values([
        {
          programId: ivProgramId,
          entityType: "fund",
          slug: `f-${randomUUID().slice(0, 8)}`,
          title: "F",
          visibleTo: program,
        },
        {
          programId: ivProgramId,
          entityType: "venture",
          slug: `v-${randomUUID().slice(0, 8)}`,
          title: "V",
          visibleTo: program,
        },
      ])
      .returning({ id: ivEntities.id });
    await db.insert(ivEntityMembers).values([
      { entityId: fund, profileId: steward, role: "owner" },
      { entityId: venture, memberEntityId: fund },
    ]);
  });

  afterEach(async () => {
    resetIVProgram();
    vi.restoreAllMocks();
    await cleanup();
  });

  it("shows a venture-only document to the members of a fund that is a member of the venture", async () => {
    const slug = `doc-${randomUUID().slice(0, 8)}`;
    await db.insert(ivDocuments).values({
      programId: ivProgramId,
      slug,
      title: "Venture diligence",
      visibleTo: [`entity:${venture}`],
    });

    authAs(steward);
    expect((await app.request(`/api/iv/commons/${slug}`)).status).toBe(200);
    expect(
      ((await (await app.request("/api/iv/commons")).json()) as { documents: Array<{ slug: string }> }).documents.map(
        (d) => d.slug,
      ),
    ).toContain(slug);

    authAs(participant);
    expect((await app.request(`/api/iv/commons/${slug}`)).status).toBe(404);
    expect(
      ((await (await app.request("/api/iv/commons")).json()) as { documents: Array<{ slug: string }> }).documents.map(
        (d) => d.slug,
      ),
    ).not.toContain(slug);
  });

  it("rejects access that names a space outside the IV program", async () => {
    const otherProgram = await createProgram({ slug: `other-${randomUUID().slice(0, 8)}`, name: "Other" });
    const [elsewhere] = await db
      .insert(ivEntities)
      .values({ programId: otherProgram, entityType: "venture", slug: `x-${randomUUID().slice(0, 8)}`, title: "X" })
      .returning({ id: ivEntities.id });

    authAs(steward);
    const post = (entityIds: string[]) =>
      app.request("/api/iv/commons", jsonInit("POST", { title: "Doc", access: { audience: "entities", entityIds } }));
    expect((await post([elsewhere.id])).status).toBe(400);
    expect((await post([])).status).toBe(400);
    expect((await post([venture])).status).toBe(201);
  });
});
