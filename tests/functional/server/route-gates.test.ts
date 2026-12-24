import { afterEach, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn() }));

import app from "@/server/api";
import { PUBLIC_PATHS } from "@/server/auth-middleware";

import { authAs, cleanup, createUser } from "./helpers";

// Every route in the API, each path parameter filled with a UUID that names
// nothing. Middleware is listed as method ALL.
const ROUTES = app.routes
  .filter(({ method }) => method !== "ALL")
  .map(({ method, path }) => ({ method, path: path.replace(/:\w+/g, "00000000-0000-4000-8000-000000000000") }))
  .filter(({ path }) => !PUBLIC_PATHS.some((p) => (typeof p === "string" ? p === path : p.test(path))));

const statuses = async (routes: typeof ROUTES) =>
  Object.fromEntries(
    await Promise.all(
      routes.map(async ({ method, path }) => [`${method} ${path}`, (await app.request(path, { method })).status]),
    ),
  );
const all = (routes: typeof ROUTES, status: number) =>
  Object.fromEntries(routes.map(({ method, path }) => [`${method} ${path}`, status]));

afterEach(cleanup);

it("answers 401 to anyone signed out, on every route that isn't public", async () => {
  expect(ROUTES.length).toBeGreaterThan(80);
  authAs(null);
  expect(await statuses(ROUTES)).toEqual(all(ROUTES, 401));
});

// A 404, so the routes don't advertise themselves. Past the gate, most would
// answer 200, or 400 for the missing body.
it("hides every admin route from a member who isn't an admin", async () => {
  const admin = ROUTES.filter(({ path }) => path.startsWith("/api/admin/"));
  expect(admin.length).toBeGreaterThan(25);
  authAs(await createUser());
  expect(await statuses(admin)).toEqual(all(admin, 404));
});
