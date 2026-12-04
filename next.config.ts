import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { withAxiom } from "next-axiom";

const isProd = process.env.NODE_ENV === "production";

// 'unsafe-eval' is needed by React Refresh under `next dev`. Production Next 15
// does not need it, so we keep it out of the production policy.
const scriptSrc = isProd ? "script-src 'self' 'unsafe-inline'" : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

// From NEXT_PUBLIC_SUPABASE_URL, so worktree lanes on offset ports work
// (docs/strategy-worktree-lanes.md).
const localSupabaseUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321");

// The browser auth client and AuthProvider token refresh call Supabase
// directly, so it has to be in connect-src for dev — but never in production.
const connectSrc = isProd
  ? "connect-src 'self' https://*.supabase.co"
  : `connect-src 'self' https://*.supabase.co ${localSupabaseUrl.origin}`;

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline'",
      // The browser calls Supabase only for auth. Data goes through Hono, and
      // Sentry and Axiom through same-origin tunnels, all under 'self'.
      connectSrc,
      "img-src 'self' data: blob: https:",
      "font-src 'self'",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "upgrade-insecure-requests",
    ].join("; "),
  },
];

// The image optimizer fetches avatars from the Supabase host, the local
// container in dev, as in the CSP above.
const remotePatterns: NonNullable<NextConfig["images"]>["remotePatterns"] = [
  { protocol: "https", hostname: "*.supabase.co", pathname: "/storage/v1/object/**" },
];
if (!isProd) {
  remotePatterns.push({
    protocol: "http",
    hostname: localSupabaseUrl.hostname,
    port: localSupabaseUrl.port,
    pathname: "/storage/v1/object/**",
  });
}

const nextConfig: NextConfig = {
  // NEXT_PUBLIC_VERCEL_ENV gates client Sentry to production regardless of
  // Vercel's system-env toggle. BUILD_ID and BUILD_TIME are the tab's frozen
  // identity, compared with /api/version for the update banner
  // (docs/strategy-deployment.md).
  env: {
    NEXT_PUBLIC_VERCEL_ENV: process.env.VERCEL_ENV ?? "",
    NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_DEPLOYMENT_ID ?? "dev",
    NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
  },
  typedRoutes: true,
  images: {
    remotePatterns,
    // 31 days, not 4h: avatar paths are immutable (a replace mints a new one),
    // and the 4h churn was most of our Storage egress (#382). Paired with
    // avatars.ts's 5-day signed-URL TTL.
    minimumCacheTTL: 2_678_400,
    // The local Supabase Storage container lives on 127.0.0.1, which
    // Next 16's optimizer blocks as an SSRF guard. Allow it in dev
    // only — production avatars come from the public *.supabase.co host.
    dangerouslyAllowLocalIP: !isProd,
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  // /profile and /profile/edit merged into /me (#376). Temporary (307)
  // rather than permanent so the URLs stay reusable later.
  async redirects() {
    return [
      { source: "/profile", destination: "/me", permanent: false },
      { source: "/profile/edit", destination: "/me", permanent: false },
    ];
  },
};

export default withSentryConfig(withAxiom(nextConfig), {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  widenClientFileUpload: true,
  // Same-origin proxy for all browser-side Sentry traffic. Named to read
  // honestly in devtools and to dodge blocklist rules that match /monitoring.
  tunnelRoute: "/error-handling",
  silent: !process.env.CI,
  sourcemaps: { disable: process.env.VERCEL_ENV !== "production" },
});
