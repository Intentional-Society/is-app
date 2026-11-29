import { and, desc, eq, isNotNull, isNull, type SQL, sql } from "drizzle-orm";

import {
  MESSAGE_BOX_MAX_LENGTH,
  MESSAGE_BOX_MAX_PROMPT_LENGTH,
  MESSAGE_BOX_VISIBILITIES,
  type MessageBoxVisibility,
} from "@/lib/program-features";

import { isUuid } from "./auth-middleware";
import { attachAvatarUrls } from "./avatars";
import { db } from "./db";
import { asObject, fieldParser, isBoolean, NOT_AN_OBJECT, type Parsed } from "./parse";
import { programExists } from "./program-features";
import { messageBoxMessages, messageBoxSettings, profiles } from "./schema";

// The message box's data layer (docs/feature-message-box.md); access checks
// are in program-features.ts.

// The live box is skimmed and read aloud, so it's capped. The admin archive
// isn't, so every archived message stays reachable.
const MESSAGE_LIMIT = 100;

export const DEFAULT_VISIBILITY: MessageBoxVisibility = "admins";

export type MessageBoxMessage = {
  id: string;
  body: string;
  createdAt: string;
  // True when the viewer wrote it, so the client can offer Edit.
  mine: boolean;
  author: {
    id: string;
    slug: string | null;
    displayName: string | null;
    avatarUrl: string | null;
  };
};

export const isVisibility = (v: unknown): v is MessageBoxVisibility =>
  typeof v === "string" && (MESSAGE_BOX_VISIBILITIES as readonly string[]).includes(v);

export const parseMessageBody = (body: unknown): Parsed<{ body: string }> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const text = obj.body;
  if (typeof text !== "string") return { error: "body must be a string" };
  const trimmed = text.trim();
  if (!trimmed) return { error: "message is empty" };
  if (trimmed.length > MESSAGE_BOX_MAX_LENGTH) {
    return { error: `message is too long (max ${MESSAGE_BOX_MAX_LENGTH} characters)` };
  }
  return { body: trimmed };
};

export type MessageBoxSettings = {
  visibility: MessageBoxVisibility;
  // Markdown shown above the textarea; null = none set.
  prompt: string | null;
};

export type MessageBoxSettingsUpdate = Partial<MessageBoxSettings>;

// At least one key is required. A blank prompt clears it.
export const parseSettingsUpdate = (body: unknown): Parsed<MessageBoxSettingsUpdate> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const update: MessageBoxSettingsUpdate = {};

  if ("visibility" in obj) {
    if (!isVisibility(obj.visibility)) return { error: 'visibility must be "members" or "admins"' };
    update.visibility = obj.visibility;
  }
  if ("prompt" in obj) {
    if (obj.prompt !== null && typeof obj.prompt !== "string") return { error: "prompt must be a string or null" };
    const prompt = typeof obj.prompt === "string" ? obj.prompt.trim() : "";
    if (prompt.length > MESSAGE_BOX_MAX_PROMPT_LENGTH) {
      return { error: `prompt is too long (max ${MESSAGE_BOX_MAX_PROMPT_LENGTH} characters)` };
    }
    update.prompt = prompt || null;
  }
  if (Object.keys(update).length === 0) return { error: "nothing to update" };
  return update;
};

export const getSettings = async (programId: string): Promise<MessageBoxSettings> => {
  const [row] = await db
    .select({ visibility: messageBoxSettings.visibility, prompt: messageBoxSettings.prompt })
    .from(messageBoxSettings)
    .where(eq(messageBoxSettings.programId, programId));
  return {
    visibility: row && isVisibility(row.visibility) ? row.visibility : DEFAULT_VISIBILITY,
    prompt: row?.prompt ?? null,
  };
};

// Upserts only the keys present; an insert takes column defaults for the rest.
export const updateSettings = async (
  programId: string,
  update: MessageBoxSettingsUpdate,
): Promise<{ ok: true } | { error: "not_found" }> => {
  if (!(await programExists(programId))) return { error: "not_found" };
  await db
    .insert(messageBoxSettings)
    .values({ programId, ...update })
    .onConflictDoUpdate({ target: messageBoxSettings.programId, set: update });
  return { ok: true };
};

// Messages with their authors, for the live box and the admin archive.
const fetchMessages = async (conditions: SQL[], order: SQL, limit?: number) => {
  const query = db
    .select({
      id: messageBoxMessages.id,
      body: messageBoxMessages.body,
      createdAt: messageBoxMessages.createdAt,
      archivedAt: messageBoxMessages.archivedAt,
      authorId: profiles.id,
      authorSlug: profiles.slug,
      authorDisplayName: profiles.displayName,
      avatarPath: profiles.avatarPath,
    })
    .from(messageBoxMessages)
    .innerJoin(profiles, eq(profiles.id, messageBoxMessages.authorId))
    .where(and(...conditions))
    .orderBy(order)
    .$dynamic();
  return attachAvatarUrls(await (limit === undefined ? query : query.limit(limit)));
};

type MessageRow = Awaited<ReturnType<typeof fetchMessages>>[number];

// One row to the shape both lists share; each list adds its own extras.
const toMessage = (r: MessageRow) => ({
  id: r.id,
  body: r.body,
  createdAt: r.createdAt.toISOString(),
  author: { id: r.authorId, slug: r.authorSlug, displayName: r.authorDisplayName, avatarUrl: r.avatarUrl },
});

// For the program page; never archived messages. Messages from hidden or
// deactivated authors show only to admins, so moderation can reach them.
export const listMessages = async (
  programId: string,
  viewer: { id: string; isAdmin: boolean },
): Promise<MessageBoxMessage[]> => {
  const conditions: SQL[] = [eq(messageBoxMessages.programId, programId), isNull(messageBoxMessages.archivedAt)];
  if (!viewer.isAdmin) {
    conditions.push(isNull(profiles.deactivatedAt), eq(profiles.hidden, false));
  }
  const rows = await fetchMessages(conditions, desc(messageBoxMessages.createdAt), MESSAGE_LIMIT);
  return rows.map((r) => ({ ...toMessage(r), mine: r.authorId === viewer.id }));
};

// `mine` is dropped: the archive is an admin list with no Edit.
export type ArchivedMessage = Omit<MessageBoxMessage, "mine"> & { archivedAt: string };

// Most recently archived first. Admin-only, so every author is included.
export const listArchivedMessages = async (programId: string): Promise<ArchivedMessage[]> => {
  const rows = await fetchMessages(
    [eq(messageBoxMessages.programId, programId), isNotNull(messageBoxMessages.archivedAt)],
    desc(messageBoxMessages.archivedAt),
  );
  return rows.map((r) => ({ ...toMessage(r), archivedAt: (r.archivedAt as Date).toISOString() }));
};

export const createMessage = async (input: {
  programId: string;
  authorId: string;
  body: string;
}): Promise<{ id: string }> => {
  const [row] = await db.insert(messageBoxMessages).values(input).returning({ id: messageBoxMessages.id });
  return { id: row.id };
};

// Scoped to one program's box. Null when either id isn't a UUID.
const inBox = (programId: string, messageId: string) =>
  isUuid(programId) && isUuid(messageId)
    ? and(eq(messageBoxMessages.id, messageId), eq(messageBoxMessages.programId, programId))
    : null;

const NOT_FOUND = { error: "not_found" } as const;

// Deletes only an archived message (clients archive, then delete after the Undo
// window), so a late delete after another admin's restore is a not_found.
export const deleteMessage = async (
  programId: string,
  messageId: string,
): Promise<{ ok: true } | { error: "not_found" }> => {
  const where = inBox(programId, messageId);
  if (!where) return NOT_FOUND;
  const deleted = await db
    .delete(messageBoxMessages)
    .where(and(where, isNotNull(messageBoxMessages.archivedAt)))
    .returning({ id: messageBoxMessages.id });
  return deleted.length > 0 ? { ok: true } : NOT_FOUND;
};

// Archive or restore; repeating is a no-op that keeps the first timestamp.
// `changed` tells a client whether another admin got there first, so it doesn't
// offer an Undo of their decision.
export const setMessageArchived = async (
  programId: string,
  messageId: string,
  archived: boolean,
): Promise<{ ok: true; changed: boolean } | { error: "not_found" }> => {
  const where = inBox(programId, messageId);
  if (!where) return NOT_FOUND;
  const updated = await db
    .update(messageBoxMessages)
    .set({ archivedAt: archived ? sql`now()` : null })
    .where(and(where, archived ? isNull(messageBoxMessages.archivedAt) : isNotNull(messageBoxMessages.archivedAt)))
    .returning({ id: messageBoxMessages.id });
  if (updated.length > 0) return { ok: true, changed: true };

  const [existing] = await db.select({ id: messageBoxMessages.id }).from(messageBoxMessages).where(where);
  return existing ? { ok: true, changed: false } : NOT_FOUND;
};

export const parseArchiveUpdate = fieldParser("archived", isBoolean, "must be a boolean");

// Someone else's message, or an archived one, is not_found, which reveals
// nothing about whether it exists. createdAt stays, so an edit doesn't reorder
// the box.
export const updateMessage = async (input: {
  programId: string;
  messageId: string;
  authorId: string;
  body: string;
}): Promise<{ ok: true } | { error: "not_found" }> => {
  const where = inBox(input.programId, input.messageId);
  if (!where) return NOT_FOUND;
  const updated = await db
    .update(messageBoxMessages)
    .set({ body: input.body })
    .where(and(where, eq(messageBoxMessages.authorId, input.authorId), isNull(messageBoxMessages.archivedAt)))
    .returning({ id: messageBoxMessages.id });
  return updated.length > 0 ? { ok: true } : NOT_FOUND;
};
