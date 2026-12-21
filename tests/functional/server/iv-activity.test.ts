import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

vi.mock("@/server/iv/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/iv/access")>();
  return {
    ...actual,
    resolveIVProgram: vi.fn(),
  };
});

import type { IVActivityItem, IVActivityPage } from "@/lib/iv/types";
import { INTENTIONAL_VENTURES_FEATURE } from "@/lib/program-features";
import app from "@/server/api";
import { db } from "@/server/db";
import { resolveIVProgram } from "@/server/iv/access";
import { sanitizeWidgets } from "@/server/iv/entities";
import {
  comments,
  events,
  ivDecisions,
  ivDocuments,
  ivEntities,
  ivEntityMembers,
  ivEntityVersions,
  ivProfileExtensions,
  ivTransactions,
  profilePrograms,
  programFeatures,
} from "@/server/schema";

import { authAs, cleanup, createProgram, createUser } from "./helpers";

// The IV activity feed (docs/design-iv-activity-feed.md): GET /api/iv/activity.
describe("IV activity feed API", () => {
  let adminUser: string;
  let aliceUser: string; // IV participant, member of the members-only venture
  let bobUser: string; // IV participant, member of nothing
  let hiddenUser: string; // IV participant with a hidden profile
  let outsiderUser: string; // IS member, not in IV
  let programId: string;

  const at = (iso: string) => new Date(iso);
  const uniqueSlug = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

  const getFeed = async (query = "") => {
    const res = await app.request(`/api/iv/activity${query}`);
    return { status: res.status, body: (await res.json()) as IVActivityPage & { error?: string } };
  };

  const allItems = async (query = "") => {
    const items: IVActivityItem[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 50; i++) {
      const sep = query ? "&" : "?";
      const { status, body } = await getFeed(`${query}${cursor ? `${sep}before=${encodeURIComponent(cursor)}` : ""}`);
      expect(status).toBe(200);
      items.push(...body.items);
      cursor = body.nextCursor;
      if (!cursor) break;
    }
    return items;
  };

  beforeEach(async () => {
    adminUser = await createUser({ displayName: "Ada Admin", slug: uniqueSlug("ada") });
    aliceUser = await createUser({ displayName: "Alice", slug: uniqueSlug("alice") });
    bobUser = await createUser({ displayName: "Bob", slug: uniqueSlug("bob") });
    hiddenUser = await createUser({ displayName: "Hidden Hal", hidden: true });
    outsiderUser = await createUser({ displayName: "Olive Outsider" });

    const slug = uniqueSlug("iv-activity");
    programId = await createProgram({ slug, name: "Intentional Ventures Activity Test" });
    await db.insert(programFeatures).values({ programId, featureKey: INTENTIONAL_VENTURES_FEATURE });
    await db.insert(profilePrograms).values([
      { profileId: adminUser, programId, assignedAt: at("2026-01-01T00:00:00.000Z") },
      { profileId: aliceUser, programId, assignedAt: at("2026-01-02T00:00:00.000Z") },
      { profileId: bobUser, programId, assignedAt: at("2026-01-03T00:00:00.000Z") },
      { profileId: hiddenUser, programId, assignedAt: at("2026-01-04T00:00:00.000Z") },
    ]);
    await db.insert(ivProfileExtensions).values({ profileId: adminUser, programId, ivRole: "admin" });

    vi.mocked(resolveIVProgram).mockResolvedValue({ id: programId, slug, name: "Intentional Ventures Activity Test" });
  });

  afterEach(async () => {
    vi.mocked(resolveIVProgram).mockReset();
    await cleanup();
  });

  it("is for IV participants and admins only", async () => {
    authAs(outsiderUser);
    expect((await getFeed()).status).toBe(403);

    authAs(bobUser);
    expect((await getFeed()).status).toBe(200);

    authAs(adminUser);
    expect((await getFeed()).status).toBe(200);
  });

  it("reports each of the nine sources with its person, verb, link and time, newest first", async () => {
    const [venture] = await db
      .insert(ivEntities)
      .values({
        programId,
        entityType: "venture",
        slug: uniqueSlug("atlas"),
        title: "Commons Atlas",
        visibleTo: [`program:${programId}`],
        createdBy: aliceUser,
        createdAt: at("2026-02-01T00:00:00.000Z"),
      })
      .returning();
    await db.insert(ivEntityMembers).values([
      // The creator's owner row is part of "created", so it doesn't appear on its own.
      { entityId: venture.id, profileId: aliceUser, role: "owner", joinedAt: at("2026-02-01T00:00:00.000Z") },
      { entityId: venture.id, profileId: bobUser, role: "co_host", joinedAt: at("2026-02-02T00:00:00.000Z") },
    ]);
    await db.insert(ivEntityVersions).values([
      // The first version is written at creation and is skipped.
      { entityId: venture.id, editedBy: aliceUser, bodyMarkdown: "v1", createdAt: at("2026-02-01T00:00:00.000Z") },
      { entityId: venture.id, editedBy: aliceUser, bodyMarkdown: "v2", createdAt: at("2026-02-03T00:00:00.000Z") },
    ]);
    await db.insert(comments).values({
      commentableType: "iv_entities",
      commentableId: venture.id,
      authorId: bobUser,
      body: "Love this direction",
      createdAt: at("2026-02-04T00:00:00.000Z"),
    });
    const docSlug = uniqueSlug("thesis");
    await db.insert(ivDocuments).values({
      programId,
      slug: docSlug,
      title: "Fund thesis draft",
      visibleTo: [`program:${programId}`],
      uploadedBy: aliceUser,
      createdAt: at("2026-02-05T00:00:00.000Z"),
    });
    await db.insert(events).values({
      programId,
      title: "IV Assembly",
      startsAt: at("2026-03-01T17:00:00.000Z"),
      endsAt: at("2026-03-01T18:00:00.000Z"),
      timeZone: "UTC",
      status: "published",
      visibility: "program",
      visibleTo: [`program:${programId}`],
      createdBy: adminUser,
      createdAt: at("2026-02-06T00:00:00.000Z"),
    });
    await db.insert(ivDecisions).values({
      programId,
      summary: "Fund the Atlas pilot",
      visibleTo: [`program:${programId}`],
      createdBy: adminUser,
      decidedAt: at("2026-02-07T00:00:00.000Z"),
    });
    await db.insert(ivTransactions).values({
      programId,
      transactionType: "disbursement",
      amount: "6000.00",
      currency: "USD",
      targetEntityId: venture.id,
      createdBy: adminUser,
      occurredAt: at("2026-02-08T00:00:00.000Z"),
    });

    authAs(bobUser);
    const items = await allItems();
    const line = (i: IVActivityItem) =>
      `${i.source} | ${i.actor?.displayName ?? "former"} ${i.verb} ${i.target?.label ?? ""} ${i.detail ?? ""}`.trim();

    expect(items.map(line)).toEqual([
      "money_moved | Ada Admin recorded a $6,000 disbursement for Commons Atlas",
      "decision_recorded | Ada Admin recorded a decision: Fund the Atlas pilot",
      "event_scheduled | Ada Admin scheduled IV Assembly for",
      "document_added | Alice added Fund thesis draft to the Learning Commons",
      "comment_posted | Bob commented on Commons Atlas “Love this direction”",
      "entity_updated | Alice updated the venture page Commons Atlas",
      "entity_joined | Bob joined the venture Commons Atlas as co-host",
      "entity_created | Alice created the venture Commons Atlas",
      // The hidden member's join is dropped for a non-admin viewer.
      "member_joined | Bob joined Intentional Ventures",
      "member_joined | Alice joined Intentional Ventures",
      "member_joined | Ada Admin joined Intentional Ventures",
    ]);

    const byId = new Map(items.map((i) => [i.source, i]));
    expect(byId.get("entity_created")?.target?.href).toBe(`/iv/ventures/${venture.slug}`);
    expect(byId.get("document_added")?.target?.href).toBe(`/iv/commons/${docSlug}`);
    expect(byId.get("event_scheduled")?.detailAt).toBe("2026-03-01T17:00:00.000Z");
    expect(byId.get("money_moved")?.occurredAt).toBe("2026-02-08T00:00:00.000Z");
    expect(byId.get("member_joined")?.actor?.slug).toBeTruthy();
  });

  it("shows each item only to viewers who could see what it points at", async () => {
    const quietId = randomUUID();
    const [restricted] = await db
      .insert(ivEntities)
      .values({
        id: quietId,
        programId,
        entityType: "venture",
        slug: uniqueSlug("quiet"),
        title: "Quiet Venture",
        visibleTo: [`entity:${quietId}`],
        createdBy: adminUser,
      })
      .returning();
    await db.insert(ivEntityMembers).values({ entityId: restricted.id, profileId: aliceUser, role: "member" });
    await db.insert(ivDocuments).values({
      programId,
      slug: uniqueSlug("private"),
      title: "Alice's private notes",
      visibleTo: [],
      uploadedBy: aliceUser,
    });
    await db.insert(comments).values({
      commentableType: "iv_entities",
      commentableId: restricted.id,
      authorId: aliceUser,
      body: "Members-only chatter",
    });

    const labelsFor = async (user: string) => {
      authAs(user);
      return (await allItems()).map((i) => `${i.source}:${i.actor?.displayName ?? ""}:${i.target?.label ?? ""}`);
    };

    const bob = await labelsFor(bobUser);
    expect(bob).not.toContain("entity_created:Ada Admin:Quiet Venture");
    expect(bob).not.toContain("entity_joined:Alice:Quiet Venture");
    expect(bob).not.toContain("comment_posted:Alice:Quiet Venture");
    expect(bob).not.toContain("document_added:Alice:Alice's private notes");
    expect(bob).not.toContain("member_joined:Hidden Hal:");

    const alice = await labelsFor(aliceUser);
    expect(alice).toContain("entity_created:Ada Admin:Quiet Venture");
    expect(alice).toContain("entity_joined:Alice:Quiet Venture");
    expect(alice).toContain("comment_posted:Alice:Quiet Venture");
    expect(alice).toContain("document_added:Alice:Alice's private notes");

    const admin = await labelsFor(adminUser);
    expect(admin).toContain("entity_created:Ada Admin:Quiet Venture");
    expect(admin).toContain("member_joined:Hidden Hal:");
    // A private document stays its uploader's, even for an IV admin.
    expect(admin).not.toContain("document_added:Alice:Alice's private notes");
  });

  it("pages newest first without repeating or skipping items that share a timestamp", async () => {
    const same = at("2026-04-01T12:00:00.000Z");
    await db.insert(ivEntities).values(
      Array.from({ length: 7 }, (_, n) => ({
        programId,
        entityType: "fund",
        slug: uniqueSlug(`fund-${n}`),
        title: `Fund ${n}`,
        visibleTo: [`program:${programId}`],
        createdBy: aliceUser,
        createdAt: same,
      })),
    );
    await db.insert(ivDecisions).values(
      Array.from({ length: 3 }, (_, n) => ({
        programId,
        summary: `Decision ${n}`,
        visibleTo: [`program:${programId}`],
        createdBy: adminUser,
        decidedAt: same,
      })),
    );

    authAs(bobUser);
    const { body: whole } = await getFeed("?limit=50");
    const paged = await allItems("?limit=3");

    expect(paged.map((i) => i.id)).toEqual(whole.items.map((i) => i.id));
    expect(new Set(paged.map((i) => i.id)).size).toBe(paged.length);
    expect(paged).toHaveLength(3 + 10); // three member joins plus the ten same-time items
    for (let i = 1; i < paged.length; i++) {
      expect(paged[i - 1].occurredAt >= paged[i].occurredAt).toBe(true);
    }
  });

  it("filters by source and rejects bad parameters", async () => {
    await db.insert(ivDecisions).values({ programId, summary: "Only decision", visibleTo: [`program:${programId}`] });
    authAs(bobUser);

    const decisions = await getFeed("?sources=decision_recorded");
    expect(decisions.status).toBe(200);
    expect(decisions.body.items.map((i) => i.source)).toEqual(["decision_recorded"]);
    expect(decisions.body.items[0].actor).toBeNull(); // no recorder: shown as a former member

    expect((await getFeed("?sources=decision_recorded,not_a_source")).status).toBe(400);
    expect((await getFeed("?limit=0")).status).toBe(400);
    expect((await getFeed("?limit=51")).status).toBe(400);
    expect((await getFeed("?before=garbage")).status).toBe(400);
  });

  it("saves only known activity sources in a feed widget's config", () => {
    const widgets = sanitizeWidgets([
      { id: "feed", type: "activity_feed", config: { sources: ["comment_posted", "bogus", "comment_posted"] } },
      { id: "feed-all", type: "activity_feed", config: { sources: "everything" } },
    ]);
    expect(widgets?.[0].config).toEqual({ sources: ["comment_posted"] });
    expect(widgets?.[1].config).toEqual({});
  });
});
