import { and, eq, inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

vi.mock(import("@/server/iv/access"), { spy: true });

import app from "@/server/api";
import { db } from "@/server/db";
import {
  eventInvitees,
  events,
  ivDecisions,
  ivDocuments,
  ivEntities,
  ivEvents,
  ivProfileExtensions,
  profilePrograms,
} from "@/server/schema";

import { authAs, cleanup, createUser, jsonInit, uniqueSlug } from "./helpers";
import { createIVProgram, resetIVProgram } from "./iv-helpers";

describe("IV meetings & decision logs API", () => {
  let ivAdminUser: string;
  let ivHostUser: string;
  let ivOtherMemberUser: string;
  let nonParticipantUser: string;
  let ivProgramId: string;

  beforeEach(async () => {
    ivAdminUser = await createUser({ displayName: "IV Admin" });
    ivHostUser = await createUser({ displayName: "IV Host" });
    ivOtherMemberUser = await createUser({ displayName: "IV Other Member" });
    nonParticipantUser = await createUser({ displayName: "IS Member" });

    ivProgramId = (await createIVProgram("IV Meetings Test")).id;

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
  });

  afterEach(async () => {
    resetIVProgram();
    await cleanup();
  });

  // An event body with every required field; tests override what they check.
  const eventBody = (overrides: Record<string, unknown> = {}) => ({
    title: "IV Sync",
    startsAt: "2026-06-01T15:00:00.000Z",
    endsAt: "2026-06-01T16:00:00.000Z",
    timeZone: "America/Los_Angeles",
    visibility: "program",
    ...overrides,
  });

  const createEvent = async (overrides: Record<string, unknown> = {}) => {
    const res = await app.request("/api/iv/meetings/events", jsonInit("POST", eventBody(overrides)));
    expect(res.status).toBe(201);
    return ((await res.json()) as { event: { id: string } }).event;
  };

  const listedEventIds = async () => {
    const res = await app.request("/api/iv/meetings");
    expect(res.status).toBe(200);
    return ((await res.json()) as { events: Array<{ id: string }> }).events.map((e) => e.id);
  };

  it("creates events for IV participants, blocks non-participants, and restricts PATCH to the creator or an IV admin", async () => {
    const [fund] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "fund",
        slug: uniqueSlug("fund-events"),
        title: "Stewardship Fund",
        stage: "active",
        visibleTo: [`program:${ivProgramId}`],
      })
      .returning({ id: ivEntities.id });

    // Non-participant IS Web member cannot create an event.
    authAs(nonParticipantUser);
    const forbiddenCreate = await app.request(
      "/api/iv/meetings/events",
      jsonInit("POST", eventBody({ title: "Unauthorized Meeting" })),
    );
    expect(forbiddenCreate.status).toBe(403);

    // IV participant creates an event.
    authAs(ivHostUser);
    const createRes = await app.request(
      "/api/iv/meetings/events",
      jsonInit(
        "POST",
        eventBody({
          title: "Q2 Capital Allocation Sync",
          description: "Review venture proposals",
          location: "https://meet.example.org/iv-q2",
          miroBoardUrl: "https://miro.com/app/board/123",
          sharedNotesUrl: "https://notes.example.org/q2",
          taggedEntityIds: [fund.id],
        }),
      ),
    );
    expect(createRes.status).toBe(201);
    const { event } = (await createRes.json()) as {
      event: {
        id: string;
        title: string;
        timeZone: string;
        location: string | null;
        miroBoardUrl: string | null;
        createdBy: { id: string } | null;
        taggedEntityIds: string[];
      };
    };
    expect(event).toMatchObject({
      title: "Q2 Capital Allocation Sync",
      timeZone: "America/Los_Angeles",
      location: "https://meet.example.org/iv-q2",
      miroBoardUrl: "https://miro.com/app/board/123",
      createdBy: { id: ivHostUser },
      taggedEntityIds: [fund.id],
    });

    // The event row is a published IV-program event; iv_events holds the extras.
    const [eventRow] = await db.select().from(events).where(eq(events.id, event.id));
    expect(eventRow).toMatchObject({ programId: ivProgramId, status: "published", visibility: "program" });
    const [extras] = await db.select().from(ivEvents).where(eq(ivEvents.eventId, event.id));
    expect(extras?.sharedNotesUrl).toBe("https://notes.example.org/q2");

    // Another IV participant who is neither creator nor admin gets 403 on PATCH.
    authAs(ivOtherMemberUser);
    const otherPatch = await app.request(
      `/api/iv/meetings/events/${event.id}`,
      jsonInit("PATCH", { minutesMarkdown: "Hijacked minutes" }),
    );
    expect(otherPatch.status).toBe(403);

    // The creator updates the event and its meeting record in one PATCH.
    authAs(ivHostUser);
    const hostPatch = await app.request(
      `/api/iv/meetings/events/${event.id}`,
      jsonInit("PATCH", {
        location: "Room 4",
        minutesMarkdown: "## Key Takeaways\n- Approved next steps",
        recordingUrl: "https://video.example.org/recording-1",
      }),
    );
    expect(hostPatch.status).toBe(200);
    const hostPatched = (
      (await hostPatch.json()) as {
        event: { location: string | null; minutesMarkdown: string | null; recordingUrl: string | null };
      }
    ).event;
    expect(hostPatched.location).toBe("Room 4");
    expect(hostPatched.minutesMarkdown).toContain("Approved next steps");
    expect(hostPatched.recordingUrl).toBe("https://video.example.org/recording-1");

    // An IV admin can also edit the event.
    authAs(ivAdminUser);
    const adminPatch = await app.request(
      `/api/iv/meetings/events/${event.id}`,
      jsonInit("PATCH", { title: "Q2 Capital Allocation Sync (Updated)" }),
    );
    expect(adminPatch.status).toBe(200);
    const adminPatched = ((await adminPatch.json()) as { event: { title: string } }).event;
    expect(adminPatched.title).toBe("Q2 Capital Allocation Sync (Updated)");
  });

  it("rejects missing or reversed times and unknown time zones", async () => {
    authAs(ivHostUser);
    const post = (overrides: Record<string, unknown>) =>
      app.request("/api/iv/meetings/events", jsonInit("POST", eventBody(overrides)));

    expect((await post({ endsAt: undefined })).status).toBe(400);
    expect((await post({ endsAt: "2026-06-01T14:00:00.000Z" })).status).toBe(400);
    expect((await post({ timeZone: "Mars/Olympus_Mons" })).status).toBe(400);
    expect((await post({ visibility: "iv_internal" })).status).toBe(400);

    const event = await createEvent();
    const reversed = await app.request(
      `/api/iv/meetings/events/${event.id}`,
      jsonInit("PATCH", { startsAt: "2026-06-01T17:00:00.000Z" }),
    );
    expect(reversed.status).toBe(400);
  });

  it("shows each event by its visibility tier and keeps the program invite in step", async () => {
    authAs(ivHostUser);
    const invitees = await createEvent({ title: "Just me", visibility: "invitees" });
    const program = await createEvent({ title: "IV only", visibility: "program" });
    const web = await createEvent({ title: "All members", visibility: "web" });

    // The creator is always invited; the program only when the tier is wider than invitees.
    const inviteRows = await db
      .select({
        eventId: eventInvitees.eventId,
        profileId: eventInvitees.profileId,
        programId: eventInvitees.programId,
      })
      .from(eventInvitees)
      .where(inArray(eventInvitees.eventId, [invitees.id, program.id]));
    expect(inviteRows).toEqual(
      expect.arrayContaining([
        { eventId: invitees.id, profileId: ivHostUser, programId: null },
        { eventId: program.id, profileId: ivHostUser, programId: null },
        { eventId: program.id, profileId: null, programId: ivProgramId },
      ]),
    );
    expect(inviteRows).toHaveLength(3);

    expect(await listedEventIds()).toEqual(expect.arrayContaining([invitees.id, program.id, web.id]));

    authAs(ivOtherMemberUser);
    const participantSees = await listedEventIds();
    expect(participantSees).toEqual(expect.arrayContaining([program.id, web.id]));
    expect(participantSees).not.toContain(invitees.id);

    authAs(nonParticipantUser);
    const memberSees = await listedEventIds();
    expect(memberSees).toContain(web.id);
    expect(memberSees).not.toContain(program.id);

    // Narrowing to invitees drops the program invite; widening restores it.
    authAs(ivHostUser);
    const narrow = await app.request(
      `/api/iv/meetings/events/${program.id}`,
      jsonInit("PATCH", { visibility: "invitees" }),
    );
    expect(narrow.status).toBe(200);
    authAs(ivOtherMemberUser);
    expect(await listedEventIds()).not.toContain(program.id);

    authAs(ivHostUser);
    await app.request(`/api/iv/meetings/events/${program.id}`, jsonInit("PATCH", { visibility: "program" }));
    const programInvites = await db
      .select()
      .from(eventInvitees)
      .where(and(eq(eventInvitees.eventId, program.id), eq(eventInvitees.programId, ivProgramId)));
    expect(programInvites).toHaveLength(1);
  });

  it("publishes meeting minutes to Learning Commons as an iv_documents record", async () => {
    const [venture] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "venture",
        slug: uniqueSlug("venture-commons"),
        title: "Commons Venture",
        stage: "active",
        visibleTo: [`program:${ivProgramId}`],
      })
      .returning({ id: ivEntities.id });

    authAs(ivHostUser);
    const event = await createEvent({
      title: "Commons Retro",
      minutesMarkdown: "# Retro Notes\nGreat collaboration.",
      visibility: "invitees",
      taggedEntityIds: [venture.id],
    });

    // Non-participant cannot publish.
    authAs(nonParticipantUser);
    const forbiddenPublish = await app.request(
      `/api/iv/meetings/events/${event.id}/publish-to-commons`,
      jsonInit("POST", {}),
    );
    expect(forbiddenPublish.status).toBe(403);

    // The creator publishes the minutes to Learning Commons.
    authAs(ivHostUser);
    const publishRes = await app.request(
      `/api/iv/meetings/events/${event.id}/publish-to-commons`,
      jsonInit("POST", { docType: "meeting_summary" }),
    );
    expect(publishRes.status).toBe(200);
    const published = (
      (await publishRes.json()) as {
        document: {
          id: string;
          docType: string;
          eventId: string | null;
          markdownContent: string;
          access: { audience: string };
          taggedEntityIds: string[];
        };
      }
    ).document;
    expect(published).toMatchObject({
      docType: "meeting_summary",
      eventId: event.id,
      // The minutes reach the meeting's own audience: its invitees.
      access: { audience: "custom", entityIds: [] },
      taggedEntityIds: [venture.id],
    });
    expect(published.markdownContent).toContain("Retro Notes");

    const dbDocs = await db.select().from(ivDocuments).where(eq(ivDocuments.id, published.id));
    expect(dbDocs).toHaveLength(1);

    // A participant who isn't invited can't see the event (404).
    authAs(ivOtherMemberUser);
    const hiddenRes = await app.request(
      `/api/iv/meetings/events/${event.id}/publish-to-commons`,
      jsonInit("POST", { docType: "meeting_summary", markdownContent: "Overwrite attempt" }),
    );
    expect(hiddenRes.status).toBe(404);
    expect((await app.request(`/api/iv/commons/${dbDocs[0].slug}`)).status).toBe(404);

    // Once invited, they can read the minutes but still can't overwrite them (403).
    await db.insert(eventInvitees).values({ eventId: event.id, profileId: ivOtherMemberUser });
    expect((await app.request(`/api/iv/commons/${dbDocs[0].slug}`)).status).toBe(200);
    const otherEditRes = await app.request(
      `/api/iv/meetings/events/${event.id}/publish-to-commons`,
      jsonInit("POST", { docType: "meeting_summary", markdownContent: "Overwrite attempt" }),
    );
    expect(otherEditRes.status).toBe(403);

    // The creator republishing updates the same document row.
    authAs(ivHostUser);
    const republishRes = await app.request(
      `/api/iv/meetings/events/${event.id}/publish-to-commons`,
      jsonInit("POST", { docType: "meeting_summary", markdownContent: "# Retro Notes\nUpdated summary." }),
    );
    expect(republishRes.status).toBe(200);
    const republished = ((await republishRes.json()) as { document: { id: string; markdownContent: string } }).document;
    expect(republished.id).toBe(published.id);
    expect(republished.markdownContent).toContain("Updated summary.");
  });

  it("publishes beside a document someone else made about the meeting", async () => {
    authAs(ivHostUser);
    const event = await createEvent({ title: "Budget sync", minutesMarkdown: "We agreed." });
    authAs(ivOtherMemberUser);
    const made = await app.request(
      "/api/iv/commons",
      jsonInit("POST", { title: "My notes", docType: "meeting_summary", eventId: event.id, markdownContent: "Mine" }),
    );
    const { document: notes } = (await made.json()) as { document: { slug: string } };

    authAs(ivHostUser);
    await app.request(`/api/iv/meetings/events/${event.id}/publish-to-commons`, jsonInit("POST", {}));
    const after = await app.request(`/api/iv/commons/${notes.slug}`);
    expect(((await after.json()) as { document: { markdownContent: string } }).document.markdownContent).toBe("Mine");
  });

  it("publishes the description when the minutes are empty", async () => {
    authAs(ivHostUser);
    const event = await createEvent({ title: "Short sync", description: "Agenda: budgets", minutesMarkdown: "" });
    const res = await app.request(`/api/iv/meetings/events/${event.id}/publish-to-commons`, jsonInit("POST", {}));
    expect(res.status).toBe(200);
    const { document } = (await res.json()) as { document: { markdownContent: string } };
    expect(document.markdownContent).toBe("Agenda: budgets");
  });

  it("keeps a space, and a decision tagged with it, to the space's members when asked to", async () => {
    authAs(ivHostUser);
    // Naming no space means the new one itself, and for a decision the tagged ones.
    const access = { audience: "entities" };
    const created = await app.request("/api/iv/ventures", jsonInit("POST", { title: "Closed Circle", access }));
    expect(created.status).toBe(201);
    const { entity } = (await created.json()) as { entity: { id: string; slug: string } };
    const logged = await app.request(
      "/api/iv/meetings/decisions",
      jsonInit("POST", { summary: "Between us", taggedEntityIds: [entity.id], access }),
    );
    expect(logged.status).toBe(201);

    const seenBy = async (user: string) => {
      authAs(user);
      const page = await app.request(`/api/iv/entities/${entity.slug}`);
      const list = (await (await app.request("/api/iv/meetings")).json()) as { decisions: { summary: string }[] };
      return [page.status, list.decisions.some((d) => d.summary === "Between us")];
    };
    expect(await seenBy(ivHostUser)).toEqual([200, true]);
    expect(await seenBy(ivOtherMemberUser)).toEqual([404, false]);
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
        visibleTo: [`program:${ivProgramId}`],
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

    // Participant creates an event and logs a decision tagged to the venture.
    authAs(ivHostUser);
    const event = await createEvent({ title: "Venture Review Call", taggedEntityIds: [venture.id] });

    const decisionRes = await app.request(
      "/api/iv/meetings/decisions",
      jsonInit("POST", {
        summary: "Approve prototype grant for Decision Venture",
        rationale: "Strong alignment with ecosystem goals.",
        eventId: event.id,
        taggedEntityIds: [venture.id],
        participantIds: [ivHostUser, ivOtherMemberUser],
        access: { audience: "program" },
      }),
    );
    expect(decisionRes.status).toBe(201);
    const { decision } = (await decisionRes.json()) as {
      decision: { id: string; summary: string; eventId: string | null; taggedEntityIds: string[] };
    };
    expect(decision.summary).toBe("Approve prototype grant for Decision Venture");
    expect(decision.eventId).toBe(event.id);
    expect(decision.taggedEntityIds).toEqual([venture.id]);

    // Verify the decision and event surface on GET /api/iv/entities/:slug.
    const entityRes = await app.request(`/api/iv/entities/${ventureSlug}`);
    expect(entityRes.status).toBe(200);
    const entityBody = (await entityRes.json()) as {
      entity: { decisions: Array<{ id: string; summary: string }>; events: Array<{ id: string }> };
    };
    expect(entityBody.entity.decisions.map((d) => d.id)).toContain(decision.id);
    expect(entityBody.entity.events.map((e) => e.id)).toContain(event.id);

    // Verify both surface on GET /api/iv/meetings.
    const meetingsRes = await app.request("/api/iv/meetings");
    expect(meetingsRes.status).toBe(200);
    const meetingsBody = (await meetingsRes.json()) as {
      decisions: Array<{ id: string }>;
      events: Array<{ id: string }>;
    };
    expect(meetingsBody.decisions.map((d) => d.id)).toContain(decision.id);
    expect(meetingsBody.events.map((e) => e.id)).toContain(event.id);

    // Deleting the event removes its meeting record and unlinks the decision.
    await db.delete(events).where(eq(events.id, event.id));
    expect(await db.select().from(ivEvents).where(eq(ivEvents.eventId, event.id))).toEqual([]);
    const [unlinked] = await db.select().from(ivDecisions).where(eq(ivDecisions.id, decision.id));
    expect(unlinked?.eventId).toBeNull();
  });
});
