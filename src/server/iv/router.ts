import { Hono } from "hono";

import { activityRoutes } from "./activity-routes";
import { commentsRoutes } from "./comments";
import { commonsRoutes } from "./commons-routes";
import { entitiesRoutes } from "./entities-routes";
import { fundsRoutes } from "./funds-routes";
import { meetingsRoutes } from "./meetings-routes";
import { portalRoutes } from "./portal-routes";
import { type IVVariables, withIVViewer } from "./route-helpers";
import { treasuryRoutes } from "./treasury-routes";
import { venturesRoutes } from "./ventures-routes";

// Mounted under `/api/iv` in `src/server/api.ts`. Every route passes through
// `requireAuth`; each enforces IV tier / entity ACLs.
export const ivRoutes = new Hono<{ Variables: IVVariables }>()
  .use("*", withIVViewer)
  .route("/portal", portalRoutes)
  .route("/activity", activityRoutes)
  .route("/entities", entitiesRoutes)
  .route("/funds", fundsRoutes)
  .route("/ventures", venturesRoutes)
  .route("/meetings", meetingsRoutes)
  .route("/commons", commonsRoutes)
  .route("/treasury", treasuryRoutes)
  .route("/comments", commentsRoutes);
