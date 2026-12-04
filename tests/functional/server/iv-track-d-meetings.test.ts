import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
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

import { INTENTIONAL_VENTURES_FEATURE } from "@/lib/program-features";
import app from "@/server/api";
import { db } from "@/server/db";
import { resolveIVProgram } from "@/server/iv/access";
import {
  ivDocuments,
  ivEntities,
  ivEntityMembers,
  ivProfileExtensions,
  profilePrograms,
  programFeatures,
} from "@/server/schema";

import { authAs, cleanup, createProgram, createUser, jsonInit } from "./helpers";

describe("Track D: IV Meetings, Sessions & Decision Logs API", () => {
  let ivAdminUser: string;
  let ivHostUser: string;
  let ivOtherMemberUser: string;
  let nonParticipantUser: string;
  let ivProgramId: string;
  let ivProgramSlug: string;

  const uniqueSlug = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

  beforeEach(async () => {
    ivAdminUser = await createUser({ displayName: "IV Admin" });
    ivHostUser = await createUser({ displayName: "IV Host" });
    ivOtherMemberUser = await createUser({ displayName: "IV Other Member" });
    nonParticipantUser = await createUser({ displayName: "IS Member" });

    ivProgramSlug = uniqueSlug("iv-track-d");
    ivProgramId = await createProgram({
      slug: ivProgramSlug,
      name: "Intentional Ventures Track D Test",
    });

    await db.insert(programFeatures).values({
      programId: ivProgramId,
      featureKey: INTENTIONAL_VENTURES_FEATURE,
    });

    await db.insert(profilePrograms).values([
      { profileId: ivAdminUser, programId: ivProgramId },
      { profileId: ivHostUser, programId: ivProgramId },
      { profileId: ivOtherMemberUser, programId: ivProgramId },
    ]);

    await db.insert(ivProfileExtensions).values({
      profileId: ivAdminUser,
      programId: ivProgramId,
      ivRole: "admin",
    });

    vi.mocked(resolveIVProgram).mockResolvedValue({
      id: ivProgramId,
      slug: ivProgramSlug,
      name: "Intentional Ventures Track D Test",
    });
  });

  afterEach(async () => {
    vi.mocked(resolveIVProgram).mockReset();
    await cleanup();
  });

  it("creates sessions for IV participants, blocks non-participants, and restricts PATCH to host or IV admin", async () => {
    const [fund] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "fund",
        slug: uniqueSlug("fund-sessions"),
        title: "Stewardship Fund",
        stage: "active",
        visibility: "iv_internal",
      })
      .returning({ id: ivEntities.id });

    // Non-participant IS Web member cannot create a session.
    authAs(nonParticipantUser);
    const forbiddenCreate = await app.request(
      "/api/iv/meetings/sessions",
      jsonInit("POST", {
        title: "Unauthorized Session",
        startsAt: "2026-06-01T15:00:00.000Z",
      }),
    );
    expect(forbiddenCreate.status).toBe(403);

    // IV participant creates a session.
    authAs(ivHostUser);
    const createRes = await app.request(
      "/api/iv/meetings/sessions",
      jsonInit("POST", {
        title: "Q2 Capital Allocation Sync",
        description: "Review venture proposals",
        startsAt: "2026-06-01T15:00:00.000Z",
        endsAt: "2026-06-01T16:00:00.000Z",
        locationOrUrl: "https://meet.example.org/iv-q2",
        miroBoardUrl: "https://miro.com/app/board/123",
        sharedNotesUrl: "https://notes.example.org/q2",
        visibility: "iv_internal",
        taggedEntityIds: [fund.id],
      }),
    );
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as {
      session: { id: string; title: string; host: { id: string } | null; taggedEntityIds: string[] };
    };
    expect(createdBody.session.title).toBe("Q2 Capital Allocation Sync");
    expect(createdBody.session.host?.id).toBe(ivHostUser);
    expect(createdBody.session.taggedEntityIds).toEqual([fund.id]);

    // Another IV participant who is NOT host or admin gets 403 on PATCH.
    authAs(ivOtherMemberUser);
    const otherPatch = await app.request(
      `/api/iv/meetings/sessions/${createdBody.session.id}`,
      jsonInit("PATCH", { minutesMarkdown: "Hijacked minutes" }),
    );
    expect(otherPatch.status).toBe(403);

    // Host updates minutes and recording URL.
    authAs(ivHostUser);
    const hostPatch = await app.request(
      `/api/iv/meetings/sessions/${createdBody.session.id}`,
      jsonInit("PATCH", {
        minutesMarkdown: "## Key Takeaways\n- Approved next steps",
        recordingUrl: "https://video.example.org/recording-1",
      }),
    );
    expect(hostPatch.status).toBe(200);
    const hostPatchedBody = (await hostPatch.json()) as {
      session: { minutesMarkdown: string | null; recordingUrl: string | null };
    };
    expect(hostPatchedBody.session.minutesMarkdown).toContain("Approved next steps");
    expect(hostPatchedBody.session.recordingUrl).toBe("https://video.example.org/recording-1");

    // IV Admin can also edit the session.
    authAs(ivAdminUser);
    const adminPatch = await app.request(
      `/api/iv/meetings/sessions/${createdBody.session.id}`,
      jsonInit("PATCH", { title: "Q2 Capital Allocation Sync (Updated)" }),
    );
    expect(adminPatch.status).toBe(200);
    const adminPatchedBody = (await adminPatch.json()) as { session: { title: string } };
    expect(adminPatchedBody.session.title).toBe("Q2 Capital Allocation Sync (Updated)");
  });

  it("publishes session minutes to Learning Commons as an iv_documents record", async () => {
    const [venture] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "venture",
        slug: uniqueSlug("venture-commons"),
        title: "Commons Venture",
        stage: "active",
        visibility: "iv_internal",
      })
      .returning({ id: ivEntities.id });

    authAs(ivHostUser);
    const sessionRes = await app.request(
      "/api/iv/meetings/sessions",
      jsonInit("POST", {
        title: "Commons Retro",
        startsAt: "2026-06-02T14:00:00.000Z",
        minutesMarkdown: "# Retro Notes\nGreat collaboration.",
        visibility: "members_only",
        taggedEntityIds: [venture.id],
      }),
    );
    expect(sessionRes.status).toBe(201);
    const { session } = (await sessionRes.json()) as { session: { id: string } };

    // Non-participant cannot publish.
    authAs(nonParticipantUser);
    const forbiddenPublish = await app.request(
      `/api/iv/meetings/sessions/${session.id}/publish-to-commons`,
      jsonInit("POST", {}),
    );
    expect(forbiddenPublish.status).toBe(403);

    // Host publishes session minutes to Learning Commons.
    authAs(ivHostUser);
    const publishRes = await app.request(
      `/api/iv/meetings/sessions/${session.id}/publish-to-commons`,
      jsonInit("POST", { docType: "meeting_summary" }),
    );
    expect(publishRes.status).toBe(200);
    const publishedBody = (await publishRes.json()) as {
      document: {
        id: string;
        docType: string;
        sessionId: string | null;
        markdownContent: string;
        visibility: string;
        taggedEntityIds: string[];
      };
    };
    expect(publishedBody.document.docType).toBe("meeting_summary");
    expect(publishedBody.document.sessionId).toBe(session.id);
    expect(publishedBody.document.markdownContent).toContain("Retro Notes");
    expect(publishedBody.document.visibility).toBe("entity_restricted");
    expect(publishedBody.document.taggedEntityIds).toEqual([venture.id]);

    const dbDocs = await db.select().from(ivDocuments).where(eq(ivDocuments.id, publishedBody.document.id));
    expect(dbDocs).toHaveLength(1);

    // Outsider IV participant not in the tagged venture cannot access the members_only session (404).
    authAs(ivOtherMemberUser);
    const hiddenRes = await app.request(
      `/api/iv/meetings/sessions/${session.id}/publish-to-commons`,
      jsonInit("POST", { docType: "meeting_summary", markdownContent: "Overwrite attempt" }),
    );
    expect(hiddenRes.status).toBe(404);

    // Once added to the tagged venture, they can see the session but still cannot overwrite the published doc (403).
    await db.insert(ivEntityMembers).values({
      entityId: venture.id,
      profileId: ivOtherMemberUser,
      role: "member",
    });
    const otherEditRes = await app.request(
      `/api/iv/meetings/sessions/${session.id}/publish-to-commons`,
      jsonInit("POST", { docType: "meeting_summary", markdownContent: "Overwrite attempt" }),
    );
    expect(otherEditRes.status).toBe(403);

    // Host updating an already-published summary updates the same document row.
    authAs(ivHostUser);
    const republishRes = await app.request(
      `/api/iv/meetings/sessions/${session.id}/publish-to-commons`,
      jsonInit("POST", { docType: "meeting_summary", markdownContent: "# Retro Notes\nUpdated summary." }),
    );
    expect(republishRes.status).toBe(200);
    const republishedBody = (await republishRes.json()) as {
      document: { id: string; markdownContent: string };
    };
    expect(republishedBody.document.id).toBe(publishedBody.document.id);
    expect(republishedBody.document.markdownContent).toContain("Updated summary.");
  });

  it("logs decisions and surfaces them on GET /api/iv/entities/:slug", async () => {
    const ventureSlug = uniqueSlug("decision-venture");
    const [venture] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "venture",
        slug: ventureSlug,
        title: "Decision Venture",
        stage: "proposal",
        visibility: "iv_internal",
      })
      .returning({ id: ivEntities.id });

    // Non-participant cannot log decisions.
    authAs(nonParticipantUser);
    const forbiddenDecision = await app.request(
      "/api/iv/meetings/decisions",
      jsonInit("POST", {
        summary: "Unauthorized decision",
        taggedEntityIds: [venture.id],
      }),
    );
    expect(forbiddenDecision.status).toBe(403);

    // Participant creates a session and logs a decision tagged to the venture.
    authAs(ivHostUser);
    const sessionRes = await app.request(
      "/api/iv/meetings/sessions",
      jsonInit("POST", {
        title: "Venture Review Call",
        startsAt: "2026-06-03T16:00:00.000Z",
        taggedEntityIds: [venture.id],
      }),
    );
    expect(sessionRes.status).toBe(201);
    const { session } = (await sessionRes.json()) as { session: { id: string } };

    const decisionRes = await app.request(
      "/api/iv/meetings/decisions",
      jsonInit("POST", {
        summary: "Approve prototype grant for Decision Venture",
        rationale: "Strong alignment with ecosystem goals.",
        sessionId: session.id,
        taggedEntityIds: [venture.id],
        participantIds: [ivHostUser, ivOtherMemberUser],
        visibility: "iv_internal",
      }),
    );
    expect(decisionRes.status).toBe(201);
    const { decision } = (await decisionRes.json()) as {
      decision: { id: string; summary: string; sessionId: string | null; taggedEntityIds: string[] };
    };
    expect(decision.summary).toBe("Approve prototype grant for Decision Venture");
    expect(decision.sessionId).toBe(session.id);
    expect(decision.taggedEntityIds).toEqual([venture.id]);

    // Verify decision surfaces on GET /api/iv/entities/:slug.
    const entityRes = await app.request(`/api/iv/entities/${ventureSlug}`);
    expect(entityRes.status).toBe(200);
    const entityBody = (await entityRes.json()) as {
      entity: { decisions: Array<{ id: string; summary: string }>; sessions: Array<{ id: string }> };
    };
    expect(entityBody.entity.decisions.map((d) => d.id)).toContain(decision.id);
    expect(entityBody.entity.sessions.map((s) => s.id)).toContain(session.id);

    // Verify decision surfaces on GET /api/iv/meetings.
    const meetingsRes = await app.request("/api/iv/meetings");
    expect(meetingsRes.status).toBe(200);
    const meetingsBody = (await meetingsRes.json()) as {
      decisions: Array<{ id: string }>;
      sessions: Array<{ id: string }>;
    };
    expect(meetingsBody.decisions.map((d) => d.id)).toContain(decision.id);
    expect(meetingsBody.sessions.map((s) => s.id)).toContain(session.id);
  });
});
