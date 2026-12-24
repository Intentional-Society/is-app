import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";

import { SUPABASE_USER_HEADER } from "@/lib/supabase/server-user";
import { config } from "@/proxy";

const runsOn = (url: string, headers?: Record<string, string>) =>
  unstable_doesMiddlewareMatch({ config, nextConfig: {}, url, headers });

describe("which requests the proxy runs on", () => {
  it.each(["/", "/members/ada", "/api/me", "/auth/callback"])("runs on %s", (url) => {
    expect(runsOn(url)).toBe(true);
  });

  it.each(["/icon.png", "/_next/static/chunk.js", "/api/version", "/error-handling"])("skips %s", (url) => {
    expect(runsOn(url)).toBe(false);
  });

  // Only the proxy may write this header, and everything after it trusts it.
  it.each(["/icon.png", "/api/version", "/api/members/x.png"])("runs on %s when it names a user", (url) => {
    expect(runsOn(url, { [SUPABASE_USER_HEADER]: "x" })).toBe(true);
  });
});
