import { Hono } from "hono";

import { isUuid } from "@/lib/guards";

import { jsonBody } from "../http";
import { objectParser } from "../parse";
import { getIVNetworkGraph } from "./network";
import { getIVPortalOverview, updateIVDashboardWidgets } from "./overview";
import { widgets } from "./parsers";
import { type IVVariables, ivError } from "./route-helpers";

const parseDashboardUpdate = objectParser({ widgets }, {});

export const portalRoutes = new Hono<{ Variables: IVVariables }>()
  .get("/", async (c) => {
    const viewer = c.get("ivViewer");
    return c.json(await getIVPortalOverview(viewer));
  })
  .patch("/dashboard", jsonBody(parseDashboardUpdate), async (c) => {
    const viewer = c.get("ivViewer");
    const result = await updateIVDashboardWidgets(viewer, c.req.valid("json").widgets);
    if ("error" in result) return ivError(c, result);
    return c.json({ widgets: result.widgets });
  })
  .get("/network", async (c) => {
    const entityIdParam = c.req.query("entityId");
    if (entityIdParam !== undefined && entityIdParam !== "" && !isUuid(entityIdParam)) {
      return c.json({ error: "entityId must be a UUID" }, 400);
    }
    const viewer = c.get("ivViewer");
    return c.json(await getIVNetworkGraph(viewer, entityIdParam || undefined));
  });
