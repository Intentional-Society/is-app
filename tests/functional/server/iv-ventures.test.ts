import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

vi.mock(import("@/server/iv/access"), { spy: true });

import type { IVEntityDetail, IVEntitySummary, IVEntityVersionSummary } from "@/lib/iv/types";
import { defaultWidgets, type IVWidgetInstance } from "@/lib/iv/widgets";
import app from "@/server/api";
import { db } from "@/server/db";
import { ivEntities, ivEntityMembers, ivEntityVersions, profilePrograms } from "@/server/schema";

import { authAs, cleanup, createUser, jsonInit, uniqueSlug } from "./helpers";
import { createIVProgram, resetIVProgram } from "./iv-helpers";

describe("IV ventures & Kanban API", () => {
  let ivAdminUser: string;
  let ivOwnerUser: string;
  let ivCoHostUser: string;
  let ivOtherUser: string;
  let nonParticipantUser: string;
  let ivProgramId: string;

  beforeEach(async () => {
    ivAdminUser = await createUser({ displayName: "IV Admin" });
    ivOwnerUser = await createUser({ displayName: "Venture Owner" });
    ivCoHostUser = await createUser({ displayName: "Venture Co-Host" });
    ivOtherUser = await createUser({ displayName: "Other IV Member" });
    nonParticipantUser = await createUser({ displayName: "IS Web Member" });

    ivProgramId = (await createIVProgram("IV Ventures Test")).id;

    await db.insert(profilePrograms).values([
      { profileId: ivAdminUser, programId: ivProgramId },
      { profileId: ivOwnerUser, programId: ivProgramId },
      { profileId: ivCoHostUser, programId: ivProgramId },
      { profileId: ivOtherUser, programId: ivProgramId },
    ]);
  });

  afterEach(async () => {
    resetIVProgram();
    await cleanup();
  });

  it("creates internal_iv and external_peripheral ventures via POST /api/iv/ventures and enforces permissions", async () => {
    // Non-participant IS Web member cannot create ventures.
    authAs(nonParticipantUser);
    const forbiddenRes = await app.request(
      "/api/iv/ventures",
      jsonInit("POST", { title: "Blocked Venture", affiliation: "internal_iv" }),
    );
    expect(forbiddenRes.status).toBe(403);

    // Invalid payloads return 400.
    authAs(ivOwnerUser);
    const emptyTitleRes = await app.request("/api/iv/ventures", jsonInit("POST", { title: "   " }));
    expect(emptyTitleRes.status).toBe(400);

    const badCoHostRes = await app.request(
      "/api/iv/ventures",
      jsonInit("POST", { title: "Bad CoHost", coHostIds: ["not-a-uuid"] }),
    );
    expect(badCoHostRes.status).toBe(400);

    // Create internal_iv venture with co-hosts, metadata, and widgets.
    const internalTitle = `Internal Venture ${randomUUID().slice(0, 8)}`;
    const widgets = defaultWidgets("venture");
    const internalRes = await app.request(
      "/api/iv/ventures",
      jsonInit("POST", {
        title: internalTitle,
        subtitleOrThesis: "Building shared civic tools",
        bodyMarkdown: "# Overview\n\nInitial venture plan.",
        stage: "proposal",
        affiliation: "internal_iv",
        access: { audience: "program" },
        coHostIds: [ivCoHostUser],
        widgets,
        metadata: {
          fundingGoal: 25000,
          revenueGenerating: true,
          externalLinks: [{ label: "Pitch Deck", url: "https://example.com/deck" }],
        },
      }),
    );
    expect(internalRes.status).toBe(201);
    const { entity: internal } = (await internalRes.json()) as { entity: IVEntitySummary };
    expect(internal.entityType).toBe("venture");
    expect(internal.title).toBe(internalTitle);
    expect(internal.stage).toBe("proposal");
    expect(internal.affiliation).toBe("internal_iv");
    expect(internal.memberCount).toBe(2);
    expect(internal.metadata.fundingGoal).toBe(25000);
    expect(internal.metadata.revenueGenerating).toBe(true);
    expect(internal.metadata.externalLinks).toEqual([{ label: "Pitch Deck", url: "https://example.com/deck" }]);

    const memberRows = await db
      .select({ profileId: ivEntityMembers.profileId, role: ivEntityMembers.role })
      .from(ivEntityMembers)
      .where(eq(ivEntityMembers.entityId, internal.id));
    expect(memberRows).toEqual(
      expect.arrayContaining([
        { profileId: ivOwnerUser, role: "owner" },
        { profileId: ivCoHostUser, role: "co_host" },
      ]),
    );

    const versionRows = await db.select().from(ivEntityVersions).where(eq(ivEntityVersions.entityId, internal.id));
    expect(versionRows).toHaveLength(1);

    // Create external_peripheral venture.
    const externalTitle = `External Project ${randomUUID().slice(0, 8)}`;
    const externalRes = await app.request(
      "/api/iv/ventures",
      jsonInit("POST", {
        title: externalTitle,
        stage: "active",
        affiliation: "external_peripheral",
        access: { audience: "web" },
      }),
    );
    expect(externalRes.status).toBe(201);
    const { entity: external } = (await externalRes.json()) as { entity: IVEntitySummary };
    expect(external.entityType).toBe("venture");
    expect(external.affiliation).toBe("external_peripheral");
    expect(external.stage).toBe("active");
    expect(external.access.audience).toBe("web");
  });

  it("persists Kanban widget column updates via PATCH, records version snapshots, and restores previous versions", async () => {
    authAs(ivOwnerUser);
    const createRes = await app.request(
      "/api/iv/ventures",
      jsonInit("POST", {
        title: `Kanban Venture ${randomUUID().slice(0, 8)}`,
        bodyMarkdown: "Version 1 body",
        stage: "active",
        affiliation: "internal_iv",
        widgets: defaultWidgets("venture"),
      }),
    );
    expect(createRes.status).toBe(201);
    const { entity: created } = (await createRes.json()) as { entity: IVEntitySummary };

    const detailBeforeRes = await app.request(`/api/iv/entities/${created.slug}`);
    expect(detailBeforeRes.status).toBe(200);
    const { entity: detailBefore } = (await detailBeforeRes.json()) as { entity: IVEntityDetail };
    const kanbanWidget = detailBefore.widgets.find((w) => w.type === "kanban_board") as
      | IVWidgetInstance<"kanban_board">
      | undefined;
    expect(kanbanWidget).toBeDefined();

    // Update Kanban columns (add card to To Do and In Progress) + bodyMarkdown.
    const card1Id = randomUUID();
    const card2Id = randomUUID();
    const updatedWidgets = detailBefore.widgets.map((w) =>
      w.type === "kanban_board"
        ? {
            ...w,
            config: {
              columns: [
                { id: "todo", title: "To Do", items: [{ id: card1Id, title: "Draft governance charter" }] },
                { id: "in-progress", title: "In Progress", items: [{ id: card2Id, title: "Prototype UI" }] },
                { id: "done", title: "Done", items: [] },
              ],
            },
          }
        : w,
    );

    const patchRes = await app.request(
      `/api/iv/entities/${created.slug}`,
      jsonInit("PATCH", {
        bodyMarkdown: "Version 2 body",
        widgets: updatedWidgets,
      }),
    );
    expect(patchRes.status).toBe(200);
    const { entity: afterPatch } = (await patchRes.json()) as { entity: IVEntityDetail };
    expect(afterPatch.bodyMarkdown).toBe("Version 2 body");

    const patchedKanban = afterPatch.widgets.find((w) => w.type === "kanban_board") as IVWidgetInstance<"kanban_board">;
    expect(patchedKanban.config.columns[0].items.map((i) => i.title)).toEqual(["Draft governance charter"]);
    expect(patchedKanban.config.columns[1].items.map((i) => i.title)).toEqual(["Prototype UI"]);

    // Verify snapshots via GET /versions and DB order.
    const versionsRes = await app.request(`/api/iv/entities/${created.slug}/versions`);
    expect(versionsRes.status).toBe(200);
    const { versions } = (await versionsRes.json()) as { versions: IVEntityVersionSummary[] };
    expect(versions).toHaveLength(2);

    const oldestFirst = await db
      .select()
      .from(ivEntityVersions)
      .where(eq(ivEntityVersions.entityId, created.id))
      .orderBy(asc(ivEntityVersions.createdAt));
    expect(oldestFirst).toHaveLength(2);
    const initialVersionId = oldestFirst[0].id;

    // Non-editor cannot restore or patch.
    authAs(ivOtherUser);
    expect((await app.request(`/api/iv/entities/${created.slug}`, jsonInit("PATCH", { title: "Hijack" }))).status).toBe(
      403,
    );
    expect(
      (await app.request(`/api/iv/entities/${created.slug}/versions/${initialVersionId}/restore`, { method: "POST" }))
        .status,
    ).toBe(403);

    // Owner restores initial version.
    authAs(ivOwnerUser);
    const restoreRes = await app.request(`/api/iv/entities/${created.slug}/versions/${initialVersionId}/restore`, {
      method: "POST",
    });
    expect(restoreRes.status).toBe(200);
    const { entity: restored } = (await restoreRes.json()) as { entity: IVEntityDetail };
    expect(restored.bodyMarkdown).toBe("Version 1 body");

    const restoredKanban = restored.widgets.find((w) => w.type === "kanban_board") as IVWidgetInstance<"kanban_board">;
    expect(restoredKanban.config.columns[0].items).toEqual([]);
    expect(restoredKanban.config.columns[1].items).toEqual([]);

    const versionsAfterRestore = await db
      .select()
      .from(ivEntityVersions)
      .where(eq(ivEntityVersions.entityId, created.id));
    expect(versionsAfterRestore).toHaveLength(3);

    // An editor sends every field each time. Only new content makes a version.
    const { entity: current } = (await (await app.request(`/api/iv/entities/${created.slug}`)).json()) as {
      entity: IVEntityDetail;
    };
    const { bodyMarkdown, widgets } = current;
    const save = await app.request(
      `/api/iv/entities/${created.slug}`,
      jsonInit("PATCH", { stage: "closed", bodyMarkdown, widgets }),
    );
    expect(save.status).toBe(200);
    expect(await db.$count(ivEntityVersions, eq(ivEntityVersions.entityId, created.id))).toBe(3);
  });

  it("manages venture team members via POST/DELETE .../members and allows proposing to a Fund", async () => {
    const [fund] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "fund",
        slug: uniqueSlug("seed-fund"),
        title: "Seed Commons Fund",
        stage: "active",
        visibleTo: [`program:${ivProgramId}`],
      })
      .returning({ id: ivEntities.id, slug: ivEntities.slug });

    authAs(ivOwnerUser);
    const createRes = await app.request(
      "/api/iv/ventures",
      jsonInit("POST", {
        title: `Team Venture ${randomUUID().slice(0, 8)}`,
        stage: "proposal",
        affiliation: "internal_iv",
      }),
    );
    expect(createRes.status).toBe(201);
    const { entity: venture } = (await createRes.json()) as { entity: IVEntitySummary };

    // Add a contributor via POST .../members.
    const addMemberRes = await app.request(
      `/api/iv/entities/${venture.slug}/members`,
      jsonInit("POST", { profileId: ivOtherUser, role: "contributor" }),
    );
    expect(addMemberRes.status).toBe(200);

    // Upgrade contributor to co_host.
    const promoteRes = await app.request(
      `/api/iv/entities/${venture.slug}/members`,
      jsonInit("POST", { profileId: ivOtherUser, role: "co_host" }),
    );
    expect(promoteRes.status).toBe(200);

    // Promoted co-host can now propose the venture to a Fund.
    authAs(ivOtherUser);
    const proposeRes = await app.request(
      `/api/iv/entities/${venture.slug}/relations`,
      jsonInit("POST", {
        targetEntityId: fund.id,
        relationType: "proposed_to",
        amount: "12000.00",
        notes: "Seed milestone funding request",
      }),
    );
    expect(proposeRes.status).toBe(201);

    // An amount it can't read is refused, never saved as none.
    const { id: relationId } = (await proposeRes.json()) as { id: string };
    authAs(ivAdminUser);
    const badAmount = await app.request(
      `/api/iv/entities/${fund.slug}/relations/${relationId}`,
      jsonInit("PATCH", { status: "approved", amount: "12,000" }),
    );
    expect(badAmount.status).toBe(400);
    authAs(ivOtherUser);

    // Cannot remove the last owner.
    const demoteLastOwnerRes = await app.request(
      `/api/iv/entities/${venture.slug}/members`,
      jsonInit("POST", { profileId: ivOwnerUser, role: "member" }),
    );
    expect(demoteLastOwnerRes.status).toBe(409);
    expect(await demoteLastOwnerRes.json()).toEqual({ error: "last_owner" });

    const removeLastOwnerRes = await app.request(`/api/iv/entities/${venture.slug}/members/${ivOwnerUser}`, {
      method: "DELETE",
    });
    expect(removeLastOwnerRes.status).toBe(409);

    // Remove co-host succeeds.
    authAs(ivOwnerUser);
    const removeCoHostRes = await app.request(`/api/iv/entities/${venture.slug}/members/${ivOtherUser}`, {
      method: "DELETE",
    });
    expect(removeCoHostRes.status).toBe(200);

    const detailRes = await app.request(`/api/iv/entities/${venture.slug}`);
    expect(detailRes.status).toBe(200);
    const { entity: detail } = (await detailRes.json()) as { entity: IVEntityDetail };
    expect(detail.members.map((m) => m.id)).toEqual([ivOwnerUser]);
    expect(detail.relations).toHaveLength(1);
    expect(detail.relations[0].relationType).toBe("proposed_to");
    expect(detail.relations[0].otherEntity.id).toBe(fund.id);
  });
});
