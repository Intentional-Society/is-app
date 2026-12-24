import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

vi.mock(import("@/server/iv/access"), { spy: true });

import app from "@/server/api";
import { db } from "@/server/db";
import { ivEntities, ivEntityMembers, ivEntityRelations, ivEntityVersions, profilePrograms } from "@/server/schema";

import { authAs, cleanup, createUser, jsonInit, uniqueSlug } from "./helpers";
import { createIVProgram, resetIVProgram } from "./iv-helpers";

describe("IV funds & proposals API", () => {
  let fundHostUser: string;
  let ventureOwnerUser: string;
  let coHostUser: string;
  let nonParticipantUser: string;
  let ivProgramId: string;

  beforeEach(async () => {
    fundHostUser = await createUser({ displayName: "Fund Host" });
    ventureOwnerUser = await createUser({ displayName: "Venture Owner" });
    coHostUser = await createUser({ displayName: "Fund Co-Host" });
    nonParticipantUser = await createUser({ displayName: "Non-IV IS Member" });

    ivProgramId = (await createIVProgram("IV Funds Test")).id;

    await db.insert(profilePrograms).values([
      { profileId: fundHostUser, programId: ivProgramId },
      { profileId: ventureOwnerUser, programId: ivProgramId },
      { profileId: coHostUser, programId: ivProgramId },
    ]);
  });

  afterEach(async () => {
    resetIVProgram();
    await cleanup();
  });

  it("allows IV participants to create a Fund with 201 and initial version snapshot, and blocks non-participants with 403", async () => {
    const title = `Commons Seed ${randomUUID().slice(0, 8)}`;

    authAs(nonParticipantUser);
    const forbiddenRes = await app.request(
      "/api/iv/funds",
      jsonInit("POST", {
        title,
        stage: "proposal",
      }),
    );
    expect(forbiddenRes.status).toBe(403);

    authAs(fundHostUser);
    const createRes = await app.request(
      "/api/iv/funds",
      jsonInit("POST", {
        title,
        subtitleOrThesis: "Backing early commons infrastructure",
        bodyMarkdown: "# Fund Charter\n\nInitial charter.",
        stage: "active",
        access: { audience: "program" },
        coHostIds: [coHostUser],
        widgets: [
          {
            id: "fund-fin",
            type: "financial_summary",
            title: "Fund Balance",
            config: { showBreakdownBars: true },
          },
        ],
        metadata: {
          currency: "USD",
          totalCommitted: 50000,
          applicationInstructions: "Submit a short proposal with budget.",
        },
      }),
    );

    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      entity: {
        id: string;
        slug: string;
        entityType: string;
        stage: string;
        memberCount: number;
        financials?: { committed: number; remaining: number; currency: string };
      };
    };

    expect(created.entity.entityType).toBe("fund");
    expect(created.entity.stage).toBe("active");
    expect(created.entity.memberCount).toBe(2);
    expect(created.entity.financials?.committed).toBe(50000);
    expect(created.entity.financials?.remaining).toBe(50000);
    expect(created.entity.financials?.currency).toBe("USD");

    const versions = await db.select().from(ivEntityVersions).where(eq(ivEntityVersions.entityId, created.entity.id));
    expect(versions).toHaveLength(1);
    expect(versions[0]?.bodyMarkdown).toBe("# Fund Charter\n\nInitial charter.");
  });

  it("rejects invalid Fund creation payloads with 400", async () => {
    authAs(fundHostUser);

    const emptyTitle = await app.request("/api/iv/funds", jsonInit("POST", { title: "   " }));
    expect(emptyTitle.status).toBe(400);

    const badCoHost = await app.request(
      "/api/iv/funds",
      jsonInit("POST", { title: `Valid ${randomUUID().slice(0, 6)}`, coHostIds: ["not-a-uuid"] }),
    );
    expect(badCoHost.status).toBe(400);

    // Refused before anything is saved, which would leave a fund with no owner.
    const title = `Orphan ${randomUUID().slice(0, 8)}`;
    const unknownCoHost = await app.request("/api/iv/funds", jsonInit("POST", { title, coHostIds: [randomUUID()] }));
    expect(unknownCoHost.status).toBe(400);
    expect(await db.$count(ivEntities, eq(ivEntities.title, title))).toBe(0);
  });

  // Every page about a fund does arithmetic on these.
  it.each([
    ["an amount that isn't a number", { totalCommitted: "abc" }],
    ["links that aren't a list", { externalLinks: "x" }],
    ["an application link that isn't a web address", { applicationLink: "example.org/apply" }],
  ])("rejects metadata with %s, on creation and on update", async (_case, metadata) => {
    authAs(fundHostUser);
    const title = `Metadata Fund ${randomUUID().slice(0, 8)}`;
    expect((await app.request("/api/iv/funds", jsonInit("POST", { title, metadata }))).status).toBe(400);

    const created = await app.request("/api/iv/funds", jsonInit("POST", { title }));
    const { entity } = (await created.json()) as { entity: { slug: string } };
    const res = await app.request(`/api/iv/entities/${entity.slug}`, jsonInit("PATCH", { metadata }));
    expect(res.status).toBe(400);
  });

  it("updates a Fund via PATCH /api/iv/entities/:slug and restores an earlier version snapshot", async () => {
    authAs(fundHostUser);
    const createRes = await app.request(
      "/api/iv/funds",
      jsonInit("POST", {
        title: `Restore Fund ${randomUUID().slice(0, 8)}`,
        bodyMarkdown: "Version 1 charter",
        stage: "idea",
        access: { audience: "program" },
        widgets: [
          {
            id: "fund-fin",
            type: "financial_summary",
            title: "Fund Balance",
            config: { showBreakdownBars: true },
          },
        ],
      }),
    );
    expect(createRes.status).toBe(201);
    const { entity: created } = (await createRes.json()) as { entity: { slug: string } };

    const patchRes = await app.request(
      `/api/iv/entities/${created.slug}`,
      jsonInit("PATCH", {
        stage: "active",
        bodyMarkdown: "Version 2 charter",
        widgets: [
          {
            id: "fund-fin",
            type: "financial_summary",
            title: "Updated Balance",
            config: { showBreakdownBars: false },
          },
          {
            id: "fund-notes",
            type: "markdown_callout",
            title: "Notes",
            config: { body: "Updated note", tone: "accent" },
          },
        ],
      }),
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as {
      entity: { stage: string; bodyMarkdown: string; widgets: Array<{ id: string }> };
    };
    expect(patched.entity.stage).toBe("active");
    expect(patched.entity.bodyMarkdown).toBe("Version 2 charter");
    expect(patched.entity.widgets).toHaveLength(2);

    const versionsRes = await app.request(`/api/iv/entities/${created.slug}/versions`);
    expect(versionsRes.status).toBe(200);
    const { versions } = (await versionsRes.json()) as {
      versions: Array<{ id: string; bodyMarkdown: string }>;
    };
    expect(versions.length).toBeGreaterThanOrEqual(2);

    const v1 = versions.find((v) => v.bodyMarkdown === "Version 1 charter");
    expect(v1).toBeDefined();

    const restoreRes = await app.request(
      `/api/iv/entities/${created.slug}/versions/${v1!.id}/restore`,
      jsonInit("POST", {}),
    );
    expect(restoreRes.status).toBe(200);
    const restored = (await restoreRes.json()) as {
      entity: { bodyMarkdown: string; widgets: Array<{ id: string; title?: string }> };
    };
    expect(restored.entity.bodyMarkdown).toBe("Version 1 charter");
    expect(restored.entity.widgets).toHaveLength(1);
    expect(restored.entity.widgets[0]?.title).toBe("Fund Balance");
  });

  it("supports Venture proposed_to submission and Fund host approval to funded_by updating live financials.allocated", async () => {
    authAs(fundHostUser);
    const fundRes = await app.request(
      "/api/iv/funds",
      jsonInit("POST", {
        title: `Allocation Fund ${randomUUID().slice(0, 8)}`,
        stage: "active",
        access: { audience: "program" },
        metadata: { currency: "EUR", totalCommitted: 20000 },
      }),
    );
    expect(fundRes.status).toBe(201);
    const { entity: fund } = (await fundRes.json()) as {
      entity: { id: string; slug: string; financials?: { committed: number; allocated: number; remaining: number } };
    };
    expect(fund.financials?.allocated).toBe(0);

    const ventureSlug = uniqueSlug("climate-venture");
    const [venture] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "venture",
        slug: ventureSlug,
        title: "Climate Commons Venture",
        stage: "proposal",
        visibleTo: [`program:${ivProgramId}`],
        createdBy: ventureOwnerUser,
      })
      .returning({ id: ivEntities.id, slug: ivEntities.slug });

    await db.insert(ivEntityMembers).values({
      entityId: venture.id,
      profileId: ventureOwnerUser,
      role: "owner",
    });

    // Venture owner proposes to the Fund.
    authAs(ventureOwnerUser);
    const proposeRes = await app.request(
      `/api/iv/entities/${venture.slug}/relations`,
      jsonInit("POST", {
        targetEntityId: fund.id,
        relationType: "proposed_to",
        amount: "7500",
        notes: "Seed grant for pilot cohort",
      }),
    );
    expect(proposeRes.status).toBe(201);
    const { id: relationId } = (await proposeRes.json()) as { id: string };

    // Venture owner cannot approve their own proposal against the Fund.
    const selfApproveRes = await app.request(
      `/api/iv/entities/${fund.slug}/relations/${relationId}`,
      jsonInit("PATCH", {
        relationType: "funded_by",
        status: "approved",
        amount: "7500",
      }),
    );
    expect(selfApproveRes.status).toBe(403);
    // Nor propose it as already approved.
    const second = await app.request(
      `/api/iv/entities/${venture.slug}/relations`,
      jsonInit("POST", { targetEntityId: fund.id, relationType: "proposed_to", status: "approved", amount: "50000" }),
    );
    const { id: secondId } = (await second.json()) as { id: string };
    const [secondRow] = await db.select().from(ivEntityRelations).where(eq(ivEntityRelations.id, secondId));
    expect(secondRow.status).toBe("pending");
    // Nor record funding from the Fund outright.
    const selfFundRes = await app.request(
      `/api/iv/entities/${venture.slug}/relations`,
      jsonInit("POST", { targetEntityId: fund.id, relationType: "funded_by", amount: "7500" }),
    );
    expect(selfFundRes.status).toBe(403);

    // Fund host approves the proposal -> transitions to funded_by + approved.
    authAs(fundHostUser);
    const approveRes = await app.request(
      `/api/iv/entities/${fund.slug}/relations/${relationId}`,
      jsonInit("PATCH", {
        relationType: "funded_by",
        status: "approved",
        amount: "6500",
      }),
    );
    expect(approveRes.status).toBe(200);

    // Live financials on Fund detail reflect the 6500 allocation.
    const detailRes = await app.request(`/api/iv/entities/${fund.slug}`);
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      entity: {
        financials?: { committed: number; allocated: number; remaining: number };
        relations: Array<{ id: string; relationType: string; status: string; amount: string | null }>;
      };
    };
    expect(detail.entity.financials?.committed).toBe(20000);
    expect(detail.entity.financials?.allocated).toBe(6500);
    expect(detail.entity.financials?.remaining).toBe(13500);

    // The amount is in the Fund's currency, on the Venture's page too.
    const ventureRes = await app.request(`/api/iv/entities/${venture.slug}`);
    const { entity: funded } = (await ventureRes.json()) as { entity: { relations: { currency: string }[] } };
    expect(funded.relations[0].currency).toBe("EUR");

    const updatedRel = detail.entity.relations.find((r) => r.id === relationId);
    expect(updatedRel?.relationType).toBe("funded_by");
    expect(updatedRel?.status).toBe("approved");
    expect(updatedRel?.amount).toBe("6500.00");
  });
});
