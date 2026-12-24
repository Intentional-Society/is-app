import { Hono } from "hono";

import { isUuid } from "@/lib/guards";
import { MESSAGE_BOX_FEATURE } from "@/lib/program-features";

import { type ApiVariables, hasAdminPowers } from "./auth-middleware";
import { jsonBody } from "./http";
import {
  createMessage,
  deleteMessage,
  getSettings,
  listArchivedMessages,
  listMessages,
  parseArchiveUpdate,
  parseMessageBody,
  parseSettingsUpdate,
  setMessageArchived,
  updateMessage,
  updateSettings,
} from "./message-box";
import { type FeatureVariables, participantsOnly, requireProgramFeature } from "./program-features";

// Mounted at /api/programs/:id/message-box; 404 for an archived program or one
// without the feature (docs/design-programs.md, "Access rule"). Members read
// when visibility is "members", admins always; only active participants post.
export const messageBoxRoutes = new Hono<{ Variables: FeatureVariables }>()
  .use("*", requireProgramFeature(MESSAGE_BOX_FEATURE))
  .get("/", async (c) => {
    const user = c.get("user");
    const programId = c.get("programId");
    const [{ visibility, prompt }, admin] = await Promise.all([getSettings(programId), hasAdminPowers(user)]);
    const canRead = visibility === "members" || admin;
    return c.json({
      visibility,
      prompt,
      canRead,
      canPost: c.get("featureParticipant"),
      canModerate: admin,
      messages: canRead ? await listMessages(programId, { id: user.id, isAdmin: admin }) : [],
    });
  })
  .post("/", jsonBody(parseMessageBody), participantsOnly, async (c) => {
    const { body } = c.req.valid("json");
    const { id } = await createMessage({ programId: c.get("programId"), authorId: c.get("user").id, body });
    return c.json({ id }, 201);
  })
  // Authors only: someone else's message is a 404, even for an admin, so its
  // existence isn't revealed.
  .patch("/messages/:messageId", jsonBody(parseMessageBody), participantsOnly, async (c) => {
    const result = await updateMessage({
      programId: c.get("programId"),
      messageId: c.req.param("messageId"),
      authorId: c.get("user").id,
      body: c.req.valid("json").body,
    });
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true });
  });

// Settings and moderation, mounted at /api/admin/programs/:id/message-box behind
// requireAdmin. They don't require the feature to be attached: detaching it keeps
// its data.
export const messageBoxAdminRoutes = new Hono<{ Variables: ApiVariables & { programId: string } }>()
  .use("*", async (c, next) => {
    const programId = c.req.param("id");
    if (!isUuid(programId)) return c.json({ error: "not_found" }, 404);
    c.set("programId", programId);
    return next();
  })
  .get("/", async (c) => c.json(await getSettings(c.get("programId"))))
  .patch("/", jsonBody(parseSettingsUpdate), async (c) => {
    const result = await updateSettings(c.get("programId"), c.req.valid("json"));
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true });
  })
  .get("/archived", async (c) => c.json({ messages: await listArchivedMessages(c.get("programId")) }))
  .patch("/messages/:messageId", jsonBody(parseArchiveUpdate), async (c) => {
    const result = await setMessageArchived(c.get("programId"), c.req.param("messageId"), c.req.valid("json").archived);
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true, changed: result.changed });
  })
  .delete("/messages/:messageId", async (c) => {
    const result = await deleteMessage(c.get("programId"), c.req.param("messageId"));
    if ("error" in result) return c.json(result, 404);
    return c.json({ ok: true });
  });
