import type { MiddlewareHandler } from "hono";
import { validator } from "hono/validator";

import { isUuid } from "@/lib/guards";

import type { Parsed } from "./parse";

// What the API's route files share for reading a request.

// Hono's own test for a JSON media type.
const JSON_MEDIA_TYPE = /^application\/([\w.-]+\+)?json$/i;

// The JSON body run through `parse`; a parse error answers 400. Going through
// hono/validator also types the RPC client's `json` input. The validator hands
// a non-JSON Content-Type an empty body without reading it, so that is a 400
// here rather than a silent no-op. With `optional`, a request without a
// Content-Type counts as sending {}.
export const jsonBody = <T extends object>(parse: (body: unknown) => Parsed<T>, { optional = false } = {}) =>
  validator("json", (body, c) => {
    const mediaType = c.req.header("content-type")?.split(";")[0].trim() ?? "";
    const isEmpty = optional && mediaType === "";
    if (!isEmpty && !JSON_MEDIA_TYPE.test(mediaType)) {
      return c.json({ error: "Content-Type must be application/json" }, 400);
    }
    const parsed = parse(isEmpty ? {} : body);
    if ("error" in parsed) return c.json({ error: (parsed as { error: string }).error }, 400);
    return parsed;
  });

// 400s unless each named path param is a UUID.
export const uuidParams =
  (...names: string[]): MiddlewareHandler =>
  async (c, next) => {
    if (names.every((name) => isUuid(c.req.param(name)))) return next();
    return c.json({ error: `${names.join(" and ")} must be ${names.length > 1 ? "UUIDs" : "a UUID"}` }, 400);
  };
