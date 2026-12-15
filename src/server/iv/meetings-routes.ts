import { Hono } from "hono";
import { validator } from "hono/validator";

import { type EventVisibility, isEventVisibility, isValidTimeZone } from "@/lib/events";
import { IV_VISIBILITIES, type IVVisibility } from "@/lib/iv/types";

import { type ApiVariables, isUuid } from "../auth-middleware";
import { asObject, NOT_AN_OBJECT, type Parsed } from "../parse";
import { resolveIVProgram, resolveIVViewer } from "./access";
import {
  type CreateIVDecisionInput,
  type CreateIVEventInput,
  createIVDecision,
  createIVEvent,
  listIVEventsAndDecisions,
  type PublishEventToCommonsInput,
  publishEventToCommons,
  type UpdateIVEventInput,
  updateIVEvent,
} from "./meetings";

const JSON_MEDIA_TYPE = /^application\/([\w.-]+\+)?json$/i;
const PUBLISH_DOC_TYPES = ["meeting_summary", "meeting_transcript"] as const;

const jsonBody = <T extends object>(parse: (body: unknown) => Parsed<T>) =>
  validator("json", (body, c) => {
    const mediaType = c.req.header("content-type")?.split(";")[0].trim() ?? "";
    if (!JSON_MEDIA_TYPE.test(mediaType)) return c.json({ error: "Content-Type must be application/json" }, 400);
    const parsed = parse(body);
    if ("error" in parsed) return c.json({ error: (parsed as { error: string }).error }, 400);
    return parsed;
  });

const optionalJsonBody = <T extends object>(parse: (body: unknown) => Parsed<T>) =>
  validator("json", (body, c) => {
    const mediaType = c.req.header("content-type")?.split(";")[0].trim() ?? "";
    if (mediaType && !JSON_MEDIA_TYPE.test(mediaType)) {
      return c.json({ error: "Content-Type must be application/json" }, 400);
    }
    const parsed = parse(mediaType ? body : {});
    if ("error" in parsed) return c.json({ error: (parsed as { error: string }).error }, 400);
    return parsed;
  });

const isOneOf = <T extends string>(allowed: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value);

function parseUuidArray(value: unknown, fieldName: string): Parsed<string[]> {
  if (!Array.isArray(value)) return { error: `${fieldName} must be an array` };
  for (const item of value) {
    if (!isUuid(item)) return { error: `${fieldName} must contain valid UUIDs` };
  }
  return value;
}

function parseOptionalStringOrNull(obj: Record<string, unknown>, fieldName: string): Parsed<string | null | undefined> {
  const val = obj[fieldName];
  if (val === undefined) return undefined;
  if (val !== null && typeof val !== "string") return { error: `${fieldName} must be string or null` };
  return val;
}

const isIsoDate = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(new Date(value).getTime());

const STRING_OR_NULL_FIELDS = [
  "description",
  "location",
  "miroBoardUrl",
  "sharedNotesUrl",
  "minutesMarkdown",
  "recordingUrl",
] as const;

function parseCreateEvent(body: unknown): Parsed<CreateIVEventInput> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (typeof obj.title !== "string" || obj.title.trim() === "") {
    return { error: "title must be a non-empty string" };
  }
  if (!isIsoDate(obj.startsAt)) return { error: "startsAt must be a valid ISO date string" };
  if (!isIsoDate(obj.endsAt)) return { error: "endsAt must be a valid ISO date string" };
  if (!isValidTimeZone(obj.timeZone)) return { error: "timeZone must be an IANA time zone name" };
  if (!isEventVisibility(obj.visibility)) return { error: "invalid visibility" };

  for (const field of STRING_OR_NULL_FIELDS) {
    const check = parseOptionalStringOrNull(obj, field);
    if (typeof check === "object" && check !== null && "error" in check) return check;
  }

  let taggedEntityIds: string[] | undefined;
  if (obj.taggedEntityIds !== undefined) {
    const parsedIds = parseUuidArray(obj.taggedEntityIds, "taggedEntityIds");
    if ("error" in parsedIds) return parsedIds;
    taggedEntityIds = parsedIds;
  }

  return {
    title: obj.title,
    description: obj.description as string | null | undefined,
    startsAt: obj.startsAt,
    endsAt: obj.endsAt,
    timeZone: obj.timeZone,
    location: obj.location as string | null | undefined,
    visibility: obj.visibility,
    miroBoardUrl: obj.miroBoardUrl as string | null | undefined,
    sharedNotesUrl: obj.sharedNotesUrl as string | null | undefined,
    minutesMarkdown: obj.minutesMarkdown as string | null | undefined,
    recordingUrl: obj.recordingUrl as string | null | undefined,
    taggedEntityIds,
  };
}

function parseUpdateEvent(body: unknown): Parsed<UpdateIVEventInput> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const out: UpdateIVEventInput = {};

  if (obj.title !== undefined) {
    if (typeof obj.title !== "string" || obj.title.trim() === "") {
      return { error: "title must be a non-empty string" };
    }
    out.title = obj.title;
  }
  if (obj.startsAt !== undefined) {
    if (!isIsoDate(obj.startsAt)) return { error: "startsAt must be a valid ISO date string" };
    out.startsAt = obj.startsAt;
  }
  if (obj.endsAt !== undefined) {
    if (!isIsoDate(obj.endsAt)) return { error: "endsAt must be a valid ISO date string" };
    out.endsAt = obj.endsAt;
  }
  if (obj.timeZone !== undefined) {
    if (!isValidTimeZone(obj.timeZone)) return { error: "timeZone must be an IANA time zone name" };
    out.timeZone = obj.timeZone;
  }
  if (obj.visibility !== undefined) {
    if (!isEventVisibility(obj.visibility)) return { error: "invalid visibility" };
    out.visibility = obj.visibility as EventVisibility;
  }

  for (const field of STRING_OR_NULL_FIELDS) {
    if (obj[field] !== undefined) {
      if (obj[field] !== null && typeof obj[field] !== "string") {
        return { error: `${field} must be string or null` };
      }
      out[field] = obj[field];
    }
  }

  if (obj.taggedEntityIds !== undefined) {
    const parsedIds = parseUuidArray(obj.taggedEntityIds, "taggedEntityIds");
    if ("error" in parsedIds) return parsedIds;
    out.taggedEntityIds = parsedIds;
  }

  return out;
}

function parsePublishToCommons(body: unknown): Parsed<PublishEventToCommonsInput> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const out: PublishEventToCommonsInput = {};

  if (obj.docType !== undefined) {
    if (!isOneOf(PUBLISH_DOC_TYPES, obj.docType)) return { error: "invalid docType" };
    out.docType = obj.docType;
  }
  if (obj.title !== undefined) {
    if (typeof obj.title !== "string") return { error: "title must be a string" };
    out.title = obj.title;
  }
  if (obj.markdownContent !== undefined) {
    if (typeof obj.markdownContent !== "string") return { error: "markdownContent must be a string" };
    out.markdownContent = obj.markdownContent;
  }

  return out;
}

function parseCreateDecision(body: unknown): Parsed<CreateIVDecisionInput> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (typeof obj.summary !== "string" || obj.summary.trim() === "") {
    return { error: "summary must be a non-empty string" };
  }
  if (obj.rationale !== undefined && obj.rationale !== null && typeof obj.rationale !== "string") {
    return { error: "rationale must be string or null" };
  }
  if (obj.decidedAt !== undefined && obj.decidedAt !== null) {
    if (typeof obj.decidedAt !== "string" || Number.isNaN(new Date(obj.decidedAt).getTime())) {
      return { error: "decidedAt must be a valid ISO date string or null" };
    }
  }
  if (obj.eventId !== undefined && obj.eventId !== null && !isUuid(obj.eventId)) {
    return { error: "eventId must be a UUID or null" };
  }
  if (obj.visibility !== undefined && !isOneOf(IV_VISIBILITIES, obj.visibility)) {
    return { error: "invalid visibility" };
  }

  let taggedEntityIds: string[] | undefined;
  if (obj.taggedEntityIds !== undefined) {
    const parsedIds = parseUuidArray(obj.taggedEntityIds, "taggedEntityIds");
    if ("error" in parsedIds) return parsedIds;
    taggedEntityIds = parsedIds;
  }

  let participantIds: string[] | undefined;
  if (obj.participantIds !== undefined) {
    const parsedIds = parseUuidArray(obj.participantIds, "participantIds");
    if ("error" in parsedIds) return parsedIds;
    participantIds = parsedIds;
  }

  return {
    summary: obj.summary,
    rationale: obj.rationale as string | null | undefined,
    decidedAt: obj.decidedAt as string | null | undefined,
    eventId: obj.eventId as string | null | undefined,
    taggedEntityIds,
    participantIds,
    visibility: obj.visibility as IVVisibility | undefined,
  };
}

export const meetingsRoutes = new Hono<{ Variables: ApiVariables }>()
  .get("/", async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const data = await listIVEventsAndDecisions(viewer);
    return c.json({
      viewer: { tier: viewer.tier, isParticipant: viewer.isParticipant, isIVAdmin: viewer.isIVAdmin },
      ...data,
    });
  })
  .post("/events", jsonBody(parseCreateEvent), async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await createIVEvent(viewer, c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "invalid_input" ? 400 : 404;
      return c.json({ error: result.error }, status);
    }
    return c.json({ event: result.event }, 201);
  })
  .patch("/events/:id", jsonBody(parseUpdateEvent), async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "id must be a UUID" }, 400);
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await updateIVEvent(viewer, id, c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "invalid_input" ? 400 : 404;
      return c.json({ error: result.error }, status);
    }
    return c.json({ event: result.event });
  })
  .post("/events/:id/publish-to-commons", optionalJsonBody(parsePublishToCommons), async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "id must be a UUID" }, 400);
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await publishEventToCommons(viewer, id, c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "invalid_input" ? 400 : 404;
      return c.json({ error: result.error }, status);
    }
    return c.json({ document: result.document });
  })
  .post("/decisions", jsonBody(parseCreateDecision), async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await createIVDecision(viewer, c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "invalid_input" ? 400 : 404;
      return c.json({ error: result.error }, status);
    }
    return c.json({ decision: result.decision }, 201);
  });
