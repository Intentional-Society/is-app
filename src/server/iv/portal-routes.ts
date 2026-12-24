import { Hono } from "hono";
import { validator } from "hono/validator";

import { isUuid } from "@/lib/guards";
import type { IVWidgetInstance } from "@/lib/iv/widgets";

import type { ApiVariables } from "../auth-middleware";
import { asObject, NOT_AN_OBJECT, type Parsed } from "../parse";
import { resolveIVProgram, resolveIVViewer } from "./access";
import { sanitizeWidgets } from "./entities";
import { getIVNetworkGraph } from "./network";
import { getIVPortalOverview, updateIVDashboardWidgets } from "./overview";

const JSON_MEDIA_TYPE = /^application\/([\w.-]+\+)?json$/i;

const jsonBody = <T extends object>(parse: (body: unknown) => Parsed<T>) =>
  validator("json", (body, c) => {
    const mediaType = c.req.header("content-type")?.split(";")[0].trim() ?? "";
    if (!JSON_MEDIA_TYPE.test(mediaType)) return c.json({ error: "Content-Type must be application/json" }, 400);
    const parsed = parse(body);
    if ("error" in parsed) return c.json({ error: (parsed as { error: string }).error }, 400);
    return parsed;
  });

function parseDashboardUpdate(body: unknown): Parsed<{ widgets: IVWidgetInstance[] }> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const widgets = sanitizeWidgets(obj.widgets);
  if (!widgets) return { error: "widgets must be a valid widget array" };
  return { widgets };
}

export const portalRoutes = new Hono<{ Variables: ApiVariables }>()
  .get("/", async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    return c.json(await getIVPortalOverview(viewer));
  })
  .patch("/dashboard", jsonBody(parseDashboardUpdate), async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const { widgets } = c.req.valid("json");
    const result = await updateIVDashboardWidgets(viewer, widgets);
    if ("error" in result) {
      return c.json({ error: result.error }, result.error === "forbidden" ? 403 : 404);
    }
    return c.json({ widgets: result.widgets });
  })
  .get("/network", async (c) => {
    const entityIdParam = c.req.query("entityId");
    if (entityIdParam !== undefined && entityIdParam !== "" && !isUuid(entityIdParam)) {
      return c.json({ error: "entityId must be a UUID" }, 400);
    }
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    return c.json(await getIVNetworkGraph(viewer, entityIdParam || undefined));
  });
