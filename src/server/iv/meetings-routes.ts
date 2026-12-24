import { Hono } from "hono";

import { isEventVisibility, isValidTimeZone } from "@/lib/events";
import { isUuid } from "@/lib/guards";

import { jsonBody } from "../http";
import { line, listOf, nullable, objectParser, oneOf, text, uuid, valid } from "../parse";
import { publishEventToCommons } from "./commons";
import { createIVDecision, createIVEvent, listIVEventsAndDecisions, updateIVEvent } from "./meetings";
import { access, isoDate } from "./parsers";
import { type IVVariables, ivError, viewerSummary } from "./route-helpers";

const PUBLISH_DOC_TYPES = ["meeting_summary", "meeting_transcript"] as const;

const EVENT_FIELDS = {
  title: line(200),
  startsAt: isoDate,
  endsAt: isoDate,
  timeZone: valid(isValidTimeZone, "must be an IANA time zone name"),
  visibility: valid(isEventVisibility, "is not a known visibility"),
};
const EVENT_EXTRAS = {
  description: nullable(text),
  location: nullable(text),
  miroBoardUrl: nullable(text),
  sharedNotesUrl: nullable(text),
  minutesMarkdown: nullable(text),
  recordingUrl: nullable(text),
  taggedEntityIds: listOf(uuid),
};
const parseCreateEvent = objectParser(EVENT_FIELDS, EVENT_EXTRAS);
const parseUpdateEvent = objectParser({}, { ...EVENT_FIELDS, ...EVENT_EXTRAS });

const parsePublishToCommons = objectParser(
  {},
  { docType: oneOf(PUBLISH_DOC_TYPES), title: text, markdownContent: text },
);

const parseCreateDecision = objectParser(
  { summary: line(500) },
  {
    rationale: nullable(text),
    decidedAt: nullable(isoDate),
    eventId: nullable(uuid),
    taggedEntityIds: listOf(uuid),
    participantIds: listOf(uuid),
    access,
  },
);

export const meetingsRoutes = new Hono<{ Variables: IVVariables }>()
  .get("/", async (c) => {
    const viewer = c.get("ivViewer");
    const data = await listIVEventsAndDecisions(viewer);
    return c.json({
      viewer: viewerSummary(viewer),
      ...data,
    });
  })
  .post("/events", jsonBody(parseCreateEvent), async (c) => {
    const viewer = c.get("ivViewer");
    const result = await createIVEvent(viewer, c.req.valid("json"));
    if ("error" in result) return ivError(c, result);
    return c.json({ event: result.event }, 201);
  })
  .patch("/events/:id", jsonBody(parseUpdateEvent), async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "id must be a UUID" }, 400);
    const viewer = c.get("ivViewer");
    const result = await updateIVEvent(viewer, id, c.req.valid("json"));
    if ("error" in result) return ivError(c, result);
    return c.json({ event: result.event });
  })
  .post("/events/:id/publish-to-commons", jsonBody(parsePublishToCommons, { optional: true }), async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "id must be a UUID" }, 400);
    const viewer = c.get("ivViewer");
    const result = await publishEventToCommons(viewer, id, c.req.valid("json"));
    if ("error" in result) return ivError(c, result);
    return c.json({ document: result.document });
  })
  .post("/decisions", jsonBody(parseCreateDecision), async (c) => {
    const viewer = c.get("ivViewer");
    const result = await createIVDecision(viewer, c.req.valid("json"));
    if ("error" in result) return ivError(c, result);
    return c.json({ decision: result.decision }, 201);
  });
