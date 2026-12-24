import { Hono } from "hono";

import { activityRoutes } from "./activity-routes";
import { commentsRoutes } from "./comments";
import { commonsRoutes } from "./commons-routes";
import { createEntityRoute, entitiesRoutes } from "./entities-routes";
import { meetingsRoutes } from "./meetings-routes";
import { portalRoutes } from "./portal-routes";
import { type IVVariables, viewerSummary, withIVViewer } from "./route-helpers";
import { treasuryRoutes } from "./treasury-routes";

// Mounted under `/api/iv` in `src/server/api.ts`. Every route passes through
// `requireAuth`; each enforces IV tier / entity ACLs.
export const ivRoutes = new Hono<{ Variables: IVVariables }>()
  .use("*", withIVViewer)
  // Who the caller is, for the frame around every IV page.
  .get("/viewer", (c) => {
    const viewer = c.get("ivViewer");
    return c.json({ viewer: { ...viewerSummary(viewer), programSlug: viewer.programSlug } });
  })
  .route("/portal", portalRoutes)
  .route("/activity", activityRoutes)
  .route("/entities", entitiesRoutes)
  .route("/funds", createEntityRoute("fund"))
  .route("/ventures", createEntityRoute("venture"))
  .route("/meetings", meetingsRoutes)
  .route("/commons", commonsRoutes)
  .route("/treasury", treasuryRoutes)
  .route("/comments", commentsRoutes);
