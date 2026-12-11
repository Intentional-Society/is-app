import { Hono } from "hono";

import type { ApiVariables } from "../auth-middleware";
import { resolveIVProgram } from "./access";
import { activityRoutes } from "./activity-routes";
import { commentsRoutes } from "./comments";
import { commonsRoutes } from "./commons-routes";
import { entitiesRoutes } from "./entities-routes";
import { fundsRoutes } from "./funds-routes";
import { meetingsRoutes } from "./meetings-routes";
import { getIVPublicOverview } from "./overview";
import { portalRoutes } from "./portal-routes";
import { treasuryRoutes } from "./treasury-routes";
import { venturesRoutes } from "./ventures-routes";

// Mounted under `/api/iv` in `src/server/api.ts`. `/api/iv/public` is listed
// in `PUBLIC_PATHS` so signed-out visitors can load the public homepage; all
// other routes pass through `requireAuth` and enforce IV tier / entity ACLs.
export const ivRoutes = new Hono<{ Variables: ApiVariables }>()
  .get("/public", async (c) => {
    const program = await resolveIVProgram();
    return c.json(await getIVPublicOverview(program));
  })
  .route("/portal", portalRoutes)
  .route("/activity", activityRoutes)
  .route("/entities", entitiesRoutes)
  .route("/funds", fundsRoutes)
  .route("/ventures", venturesRoutes)
  .route("/meetings", meetingsRoutes)
  .route("/commons", commonsRoutes)
  .route("/treasury", treasuryRoutes)
  .route("/comments", commentsRoutes);
