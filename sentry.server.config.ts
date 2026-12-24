import { init as Sentry_init } from "@sentry/nextjs";

import { tagE2eServerEvent } from "@/lib/sentry-environment";
import { scrubServerEvent } from "@/lib/sentry-scrub";

Sentry_init({
  dsn: process.env.SENTRY_DSN,
  // Report from production deploys only — mirrors the client gate in
  // instrumentation-client.ts.
  enabled: process.env.VERCEL_ENV === "production",
  tracesSampleRate: 0.1,
  includeLocalVariables: true,
  beforeSend: (event) => scrubServerEvent(tagE2eServerEvent(event)),
  beforeSendTransaction: (event) => scrubServerEvent(tagE2eServerEvent(event)),
});
