import type { Event } from "@sentry/nextjs";

const AUTH_ROUTE_FRAGMENTS = ["/auth/", "/signin", "/signup"] as const;

const isAuthRoute = (url: string): boolean => AUTH_ROUTE_FRAGMENTS.some((fragment) => url.includes(fragment));

// Both run on errors and on transactions, which Sentry hands to separate hooks.

// Auth callback URLs can carry tokens (?code=..., ?access_token=...). Drop the
// query string on auth routes so the event still ships with its path intact.
export const scrubClientEvent = <E extends Event>(event: E): E => {
  const { request } = event;
  if (request?.url && isAuthRoute(request.url)) {
    request.url = request.url.split("?")[0];
    delete request.query_string;
  }
  return event;
};

// What identifies or signs in a member never belongs in a report.
const PRIVATE_HEADERS = [
  "authorization",
  "cookie",
  "x-supabase-user",
  "x-ci-reset-token",
  "x-vercel-oidc-token",
] as const;

export const scrubServerEvent = <E extends Event>(event: E): E => {
  const { request } = event;
  if (request) {
    delete request.cookies;
    for (const header of PRIVATE_HEADERS) delete request.headers?.[header];
  }
  // Next's own span attribute: the request's path and query.
  const trace = event.contexts?.trace?.data;
  const target = trace?.["http.target"];
  if (trace && typeof target === "string" && isAuthRoute(target)) trace["http.target"] = target.split("?")[0];
  return scrubClientEvent(event);
};
