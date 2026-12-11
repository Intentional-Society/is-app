import { Hono } from "hono";

import { IV_ACTIVITY_SOURCES, type IVActivitySource, isIVActivitySource } from "@/lib/iv/types";

import type { ApiVariables } from "../auth-middleware";
import { resolveIVProgram, resolveIVViewer } from "./access";
import { ACTIVITY_PAGE_MAX, listIVActivity } from "./activity";

const DEFAULT_LIMIT = 20;

// GET /api/iv/activity?sources=a,b&limit=20&before=<cursor>
// `sources` absent or empty = every source; `before` = the previous page's
// `nextCursor`. IV participants and IV admins only.
export const activityRoutes = new Hono<{ Variables: ApiVariables }>().get("/", async (c) => {
  const sourcesParam = c.req.query("sources")?.trim() ?? "";
  let sources: IVActivitySource[] = [...IV_ACTIVITY_SOURCES];
  if (sourcesParam !== "") {
    const parts = sourcesParam
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s !== "");
    const unknown = parts.filter((s) => !isIVActivitySource(s));
    if (unknown.length > 0) return c.json({ error: `unknown activity source: ${unknown.join(", ")}` }, 400);
    sources = [...new Set(parts as IVActivitySource[])];
  }

  const limitParam = c.req.query("limit");
  const limit = limitParam === undefined || limitParam === "" ? DEFAULT_LIMIT : Number(limitParam);
  if (!Number.isInteger(limit) || limit < 1 || limit > ACTIVITY_PAGE_MAX) {
    return c.json({ error: `limit must be a whole number from 1 to ${ACTIVITY_PAGE_MAX}` }, 400);
  }

  const before = c.req.query("before");
  const program = await resolveIVProgram();
  const viewer = await resolveIVViewer(program, c.get("user"));
  const result = await listIVActivity(viewer, { sources, limit, cursor: before || null });
  if ("error" in result) {
    return result.error === "forbidden"
      ? c.json({ error: "forbidden" }, 403)
      : c.json({ error: "before is not a valid cursor" }, 400);
  }
  return c.json(result);
});
