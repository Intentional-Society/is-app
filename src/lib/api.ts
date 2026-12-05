import { hc } from "hono/client";

import { trackedFetch } from "@/lib/pending-writes";
import type { ApiRoutes } from "@/server/api";

export const apiClient = hc<ApiRoutes>("/", {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => trackedFetch(input, { ...init, credentials: "include" }),
});
