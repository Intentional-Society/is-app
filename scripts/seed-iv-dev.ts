import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { defaultWidgets } from "../src/lib/iv/widgets.js";
import {
  ivDecisions,
  ivDocuments,
  ivEntities,
  ivEntityMembers,
  ivEntityRelations,
  ivEvents,
  ivProfileExtensions,
  ivTransactions,
} from "../src/server/iv/schema.js";
import { eventInvitees, events } from "../src/server/schema.js";

const IV_PROGRAM_ID = "00000000-0000-0000-0000-0000000000a7";
// Access keys (docs/design-access-control.md).
const PUBLIC = ["public"];
const WEB = ["web"];
const IV = [`program:${IV_PROGRAM_ID}`];

const ARIA_ID = "00000000-0000-0000-0000-000000000001";
const MARCUS_ID = "00000000-0000-0000-0000-000000000002";
const LEILA_ID = "00000000-0000-0000-0000-000000000003";
const PRIYA_ID = "00000000-0000-0000-0000-000000000005";
const SOREN_ID = "00000000-0000-0000-0000-000000000006";

const FUND_STORY_ID = "00000000-0000-0000-0000-000000001001";
const FUND_SEED_ID = "00000000-0000-0000-0000-000000001002";
const VENTURE_ATLAS_ID = "00000000-0000-0000-0000-000000001003";
const VENTURE_LAB_ID = "00000000-0000-0000-0000-000000001004";
const VENTURE_COHOUSING_ID = "00000000-0000-0000-0000-000000001005";

const EVENT_1_ID = "00000000-0000-0000-0000-000000002001";
const EVENT_2_ID = "00000000-0000-0000-0000-000000002002";

const DECISION_1_ID = "00000000-0000-0000-0000-000000003001";
const DECISION_2_ID = "00000000-0000-0000-0000-000000003002";
const DECISION_3_ID = "00000000-0000-0000-0000-000000003003";

const DOC_STORY_ID = "00000000-0000-0000-0000-000000004001";
const DOC_MINUTES_ID = "00000000-0000-0000-0000-000000004002";
const DOC_RESTRICTED_ID = "00000000-0000-0000-0000-000000004003";

const TX_1_ID = "00000000-0000-0000-0000-000000005001";
const TX_2_ID = "00000000-0000-0000-0000-000000005002";
const TX_3_ID = "00000000-0000-0000-0000-000000005003";
const TX_4_ID = "00000000-0000-0000-0000-000000005004";

const REL_1_ID = "00000000-0000-0000-0000-000000006001";
const REL_2_ID = "00000000-0000-0000-0000-000000006002";

// Seed times are spread over the past six weeks so the activity feed reads as a
// plausible history rather than one instant (docs/design-iv-activity-feed.md).
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

export async function seedIVDevData(db: PostgresJsDatabase): Promise<{ inserted: number; skipped: number }> {
  let inserted = 0;
  let total = 0;

  const profileRows: (typeof ivProfileExtensions.$inferInsert)[] = [
    {
      profileId: ARIA_ID,
      programId: IV_PROGRAM_ID,
      ivRole: "admin",
      headline: "IV System Steward & Fund Co-Host",
      dashboardConfig: { widgets: defaultWidgets("dashboard") },
    },
    {
      profileId: MARCUS_ID,
      programId: IV_PROGRAM_ID,
      ivRole: "member",
      headline: "Relational Practice Lab Co-Host",
      dashboardConfig: { widgets: defaultWidgets("dashboard") },
    },
    {
      profileId: LEILA_ID,
      programId: IV_PROGRAM_ID,
      ivRole: "member",
      headline: "Story & Culture Fund Steward",
      dashboardConfig: { widgets: defaultWidgets("dashboard") },
    },
  ];
  total += profileRows.length;
  inserted += (
    await db
      .insert(ivProfileExtensions)
      .values(profileRows)
      .onConflictDoNothing()
      .returning({ id: ivProfileExtensions.profileId })
  ).length;

  const entityRows: (typeof ivEntities.$inferInsert)[] = [
    {
      id: FUND_STORY_ID,
      programId: IV_PROGRAM_ID,
      entityType: "fund",
      slug: "story-culture-fund",
      title: "Story & Culture Fund",
      subtitleOrThesis: "Supporting narrative, sensemaking, and community media across Intentional Ventures.",
      bodyMarkdown:
        "## Investment Thesis\n\nThis pool funds small, high-leverage storytelling and documentation experiments that help the wider network learn from real practice.",
      stage: "active",
      affiliation: "internal_iv",
      visibleTo: PUBLIC,
      widgets: defaultWidgets("fund"),
      metadata: {
        currency: "USD",
        totalCommitted: 25000,
        applicationInstructions: "Tag a Venture in `proposal` stage and share your thesis in comments.",
      },
      createdBy: ARIA_ID,
      createdAt: daysAgo(40),
    },
    {
      id: FUND_SEED_ID,
      programId: IV_PROGRAM_ID,
      entityType: "fund",
      slug: "regenerative-seed-pool",
      title: "Regenerative Seed Pool",
      subtitleOrThesis: "Early-stage micro-grants for collaborative prototypes emerging from IV cohorts.",
      bodyMarkdown: "## Pool Scope\n\nCurrently forming its steward circle and decision criteria for Q1 micro-grants.",
      stage: "proposal",
      affiliation: "internal_iv",
      visibleTo: IV,
      widgets: defaultWidgets("fund"),
      metadata: {
        currency: "USD",
        totalCommitted: 15000,
      },
      createdBy: MARCUS_ID,
      createdAt: daysAgo(34),
    },
    {
      id: VENTURE_ATLAS_ID,
      programId: IV_PROGRAM_ID,
      entityType: "venture",
      slug: "commons-atlas",
      title: "Commons Atlas",
      subtitleOrThesis: "An open map of relational practices, case studies, and shared learning artifacts.",
      bodyMarkdown:
        "## What We Are Building\n\nCommons Atlas synthesizes interviews, transcripts, and field notes into an open, queryable archive.",
      stage: "active",
      affiliation: "internal_iv",
      visibleTo: PUBLIC,
      widgets: defaultWidgets("venture"),
      metadata: {
        fundingGoal: 12000,
        revenueGenerating: false,
      },
      createdBy: LEILA_ID,
      createdAt: daysAgo(30),
    },
    {
      id: VENTURE_LAB_ID,
      programId: IV_PROGRAM_ID,
      entityType: "venture",
      slug: "relational-practice-lab",
      title: "Relational Practice Lab",
      subtitleOrThesis: "Experimental facilitator training pods testing peer-feedback rituals.",
      bodyMarkdown:
        "## Proposal Summary\n\nSeeking seed funding for a 12-week facilitator cohort with open-source curriculum notes.",
      stage: "proposal",
      affiliation: "internal_iv",
      visibleTo: IV,
      widgets: defaultWidgets("venture"),
      metadata: {
        fundingGoal: 8000,
        revenueGenerating: false,
      },
      createdBy: MARCUS_ID,
      createdAt: daysAgo(21),
    },
    {
      id: VENTURE_COHOUSING_ID,
      programId: IV_PROGRAM_ID,
      entityType: "venture",
      slug: "copenhagen-cohousing-guild",
      title: "Copenhagen Co-Housing Guild",
      subtitleOrThesis: "Member-led neighbourhood commons initiative connected to IV through Søren Madsen.",
      bodyMarkdown:
        "## External Peripheral Project\n\nConnected to Intentional Ventures via Søren for mutual learning on container design and shared governance.",
      stage: "active",
      affiliation: "external_peripheral",
      visibleTo: WEB,
      widgets: defaultWidgets("venture"),
      metadata: {
        revenueGenerating: true,
      },
      createdBy: SOREN_ID,
      createdAt: daysAgo(18),
    },
  ];
  total += entityRows.length;
  inserted += (await db.insert(ivEntities).values(entityRows).onConflictDoNothing().returning({ id: ivEntities.id }))
    .length;

  const memberRows: (typeof ivEntityMembers.$inferInsert)[] = [
    { entityId: FUND_STORY_ID, profileId: ARIA_ID, role: "owner", joinedAt: daysAgo(40) },
    // A group member: the fund's stewards share the venture's member access.
    { entityId: VENTURE_ATLAS_ID, memberEntityId: FUND_STORY_ID, role: "member", joinedAt: daysAgo(29) },
    { entityId: FUND_STORY_ID, profileId: LEILA_ID, role: "co_host", joinedAt: daysAgo(39) },
    { entityId: FUND_SEED_ID, profileId: MARCUS_ID, role: "owner", joinedAt: daysAgo(34) },
    { entityId: VENTURE_ATLAS_ID, profileId: LEILA_ID, role: "owner", joinedAt: daysAgo(30) },
    { entityId: VENTURE_ATLAS_ID, profileId: PRIYA_ID, role: "contributor", joinedAt: daysAgo(26) },
    { entityId: VENTURE_LAB_ID, profileId: MARCUS_ID, role: "owner", joinedAt: daysAgo(21) },
    { entityId: VENTURE_COHOUSING_ID, profileId: SOREN_ID, role: "owner", joinedAt: daysAgo(18) },
  ];
  total += memberRows.length;
  inserted += (
    await db.insert(ivEntityMembers).values(memberRows).onConflictDoNothing().returning({ id: ivEntityMembers.id })
  ).length;

  const relationRows: (typeof ivEntityRelations.$inferInsert)[] = [
    {
      id: REL_1_ID,
      sourceEntityId: VENTURE_ATLAS_ID,
      targetEntityId: FUND_STORY_ID,
      relationType: "funded_by",
      amount: "12000.00",
      status: "active",
      notes: "Approved $12k allocation; $6k first tranche disbursed.",
    },
    {
      id: REL_2_ID,
      sourceEntityId: VENTURE_LAB_ID,
      targetEntityId: FUND_SEED_ID,
      relationType: "proposed_to",
      amount: "8000.00",
      status: "pending",
      notes: "Under review for Q1 micro-grant cycle.",
    },
  ];
  total += relationRows.length;
  inserted += (
    await db
      .insert(ivEntityRelations)
      .values(relationRows)
      .onConflictDoNothing()
      .returning({ id: ivEntityRelations.id })
  ).length;

  const now = Date.now();
  const eventRows = [
    {
      id: EVENT_1_ID,
      programId: IV_PROGRAM_ID,
      title: "IV Monthly Assembly & Treasury Check-In",
      description: "Open assembly reviewing fund balances, venture updates, and upcoming proposals.",
      startsAt: new Date(now + 7 * 24 * 60 * 60 * 1000),
      endsAt: new Date(now + 7 * 24 * 60 * 60 * 1000 + 90 * 60 * 1000),
      timeZone: "America/Los_Angeles",
      location: "https://meet.example.org/iv-monthly",
      status: "published",
      visibility: "public",
      visibleTo: PUBLIC,
      createdBy: ARIA_ID,
      createdAt: daysAgo(2),
    },
    {
      id: EVENT_2_ID,
      programId: IV_PROGRAM_ID,
      title: "Story & Culture Fund Allocation Review",
      description: "Working session reviewing Commons Atlas milestone deliverables.",
      startsAt: new Date(now - 10 * 24 * 60 * 60 * 1000),
      endsAt: new Date(now - 10 * 24 * 60 * 60 * 1000 + 60 * 60 * 1000),
      timeZone: "Europe/London",
      status: "published",
      visibility: "program",
      visibleTo: [`event:${EVENT_2_ID}`, ...IV],
      createdBy: LEILA_ID,
      createdAt: daysAgo(14),
    },
  ];
  total += eventRows.length;
  inserted += (await db.insert(events).values(eventRows).onConflictDoNothing().returning({ id: events.id })).length;

  // Each event invites its creator and the IV program.
  await db
    .insert(eventInvitees)
    .values(
      eventRows.flatMap((e) => [
        { eventId: e.id, profileId: e.createdBy },
        { eventId: e.id, programId: IV_PROGRAM_ID },
      ]),
    )
    .onConflictDoNothing();

  await db
    .insert(ivEvents)
    .values([
      { eventId: EVENT_1_ID, taggedEntityIds: [FUND_STORY_ID, VENTURE_ATLAS_ID] },
      {
        eventId: EVENT_2_ID,
        minutesMarkdown: "## Key Notes\n\nReviewed Commons Atlas progress and confirmed tranche 1 disbursement.",
        taggedEntityIds: [FUND_STORY_ID, VENTURE_ATLAS_ID],
      },
    ])
    .onConflictDoNothing();

  const decisionRows = [
    {
      id: DECISION_1_ID,
      programId: IV_PROGRAM_ID,
      summary: "Approve $12,000 allocation from Story & Culture Fund to Commons Atlas",
      rationale: "Unanimous consent from fund stewards following milestone review.",
      eventId: EVENT_2_ID,
      taggedEntityIds: [FUND_STORY_ID, VENTURE_ATLAS_ID],
      participantIds: [ARIA_ID, LEILA_ID, PRIYA_ID],
      visibleTo: IV,
      createdBy: ARIA_ID,
      decidedAt: daysAgo(10),
    },
    {
      id: DECISION_2_ID,
      programId: IV_PROGRAM_ID,
      summary: "Adopt dual-layer physical vs. conceptual ledger convention for IV treasury",
      rationale: "Keeps fiscal sponsor bank custody clearly separated from programmatic fund earmarks.",
      taggedEntityIds: [FUND_STORY_ID, FUND_SEED_ID],
      participantIds: [ARIA_ID, MARCUS_ID],
      visibleTo: IV,
      createdBy: ARIA_ID,
      decidedAt: daysAgo(25),
    },
    {
      id: DECISION_3_ID,
      programId: IV_PROGRAM_ID,
      summary: "Open monthly IV Assembly to IS Web members and public observers",
      rationale: "Supports transparent learning while keeping working fund reviews IV-internal.",
      eventId: EVENT_1_ID,
      taggedEntityIds: [],
      participantIds: [ARIA_ID, LEILA_ID],
      visibleTo: PUBLIC,
      createdBy: ARIA_ID,
      decidedAt: daysAgo(3),
    },
  ];
  total += decisionRows.length;
  inserted += (
    await db.insert(ivDecisions).values(decisionRows).onConflictDoNothing().returning({ id: ivDecisions.id })
  ).length;

  const docRows: (typeof ivDocuments.$inferInsert)[] = [
    {
      id: DOC_STORY_ID,
      programId: IV_PROGRAM_ID,
      slug: "why-we-built-a-shared-learning-commons",
      title: "Why We Built a Shared Learning Commons",
      docType: "story",
      markdownContent:
        "# Why We Built a Shared Learning Commons\n\nEvery fund and venture generates insights that usually disappear into scattered docs. Storing canonical Markdown alongside clear access boundaries keeps collective intelligence searchable and portable.",
      visibleTo: PUBLIC,
      taggedEntityIds: [VENTURE_ATLAS_ID],
      uploadedBy: LEILA_ID,
      createdAt: daysAgo(12),
    },
    {
      id: DOC_MINUTES_ID,
      programId: IV_PROGRAM_ID,
      slug: "story-fund-allocation-review-notes",
      title: "Story Fund Allocation Review — Meeting Summary",
      docType: "meeting_summary",
      markdownContent:
        "# Meeting Summary\n\n- Confirmed $6,000 initial disbursement to Commons Atlas.\n- Next check-in scheduled in 30 days.",
      visibleTo: IV,
      taggedEntityIds: [FUND_STORY_ID, VENTURE_ATLAS_ID],
      eventId: EVENT_2_ID,
      uploadedBy: ARIA_ID,
      createdAt: daysAgo(9),
    },
    {
      id: DOC_RESTRICTED_ID,
      programId: IV_PROGRAM_ID,
      slug: "story-fund-steward-banking-notes",
      title: "Story Fund Steward Banking & Custody Notes",
      docType: "note",
      markdownContent:
        "# Restricted Steward Notes\n\nInternal fiscal sponsor reconciliation instructions for Story & Culture Fund stewards only.",
      visibleTo: [`entity:${FUND_STORY_ID}`],
      taggedEntityIds: [FUND_STORY_ID],
      uploadedBy: ARIA_ID,
      createdAt: daysAgo(8),
    },
  ];
  total += docRows.length;
  inserted += (await db.insert(ivDocuments).values(docRows).onConflictDoNothing().returning({ id: ivDocuments.id }))
    .length;

  const txRows: (typeof ivTransactions.$inferInsert)[] = [
    {
      id: TX_1_ID,
      programId: IV_PROGRAM_ID,
      transactionType: "inflow_donation",
      isPhysicalMovement: true,
      amount: "40000.00",
      currency: "USD",
      custodialAccountLabel: "Relational Dojo Fiscal Sponsor",
      stewardId: ARIA_ID,
      sourceProfileId: ARIA_ID,
      notes: "Initial anchor contribution to IV Treasury.",
      createdBy: ARIA_ID,
      occurredAt: daysAgo(38),
    },
    {
      id: TX_2_ID,
      programId: IV_PROGRAM_ID,
      transactionType: "conceptual_allocation",
      isPhysicalMovement: false,
      amount: "25000.00",
      currency: "USD",
      custodialAccountLabel: "Relational Dojo Fiscal Sponsor",
      stewardId: ARIA_ID,
      targetEntityId: FUND_STORY_ID,
      notes: "Conceptual earmark to Story & Culture Fund.",
      createdBy: ARIA_ID,
      occurredAt: daysAgo(37),
    },
    {
      id: TX_3_ID,
      programId: IV_PROGRAM_ID,
      transactionType: "conceptual_allocation",
      isPhysicalMovement: false,
      amount: "15000.00",
      currency: "USD",
      custodialAccountLabel: "Relational Dojo Fiscal Sponsor",
      stewardId: MARCUS_ID,
      targetEntityId: FUND_SEED_ID,
      notes: "Conceptual earmark to Regenerative Seed Pool.",
      createdBy: MARCUS_ID,
      occurredAt: daysAgo(33),
    },
    {
      id: TX_4_ID,
      programId: IV_PROGRAM_ID,
      transactionType: "disbursement",
      isPhysicalMovement: true,
      amount: "6000.00",
      currency: "USD",
      custodialAccountLabel: "Relational Dojo Fiscal Sponsor",
      stewardId: ARIA_ID,
      sourceEntityId: FUND_STORY_ID,
      targetEntityId: VENTURE_ATLAS_ID,
      notes: "Tranche 1 physical disbursement to Commons Atlas.",
      createdBy: ARIA_ID,
      occurredAt: daysAgo(9),
    },
  ];
  total += txRows.length;
  inserted += (
    await db.insert(ivTransactions).values(txRows).onConflictDoNothing().returning({ id: ivTransactions.id })
  ).length;

  return { inserted, skipped: total - inserted };
}
