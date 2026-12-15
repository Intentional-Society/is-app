import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

const connectionString =
  process.env.DATABASE_URL ??
  (() => {
    throw new Error("DATABASE_URL is not set");
  })();

// Cache the postgres-js client on globalThis in dev so HMR module
// reloads reuse the same pool instead of leaking a fresh ~10-connection
// pool every time `src/server/db.ts` is re-evaluated. Without this the
// dev DB exhausts max_connections after a few dozen edits and starts
// rejecting new sessions with "remaining connection slots are reserved
// for roles with the SUPERUSER attribute". In production the
// globalThis branch is bypassed, so a single fresh client is created
// once at process start as usual.
declare global {
  // globalThis augmentation requires `var` — `let`/`const` don't declare a global.
  var __pgClient: ReturnType<typeof postgres> | undefined;
}

// `prepare: false` — adopted as a #149 isolation experiment (#296). The A/B
// answered "not a factor": the #149 failure signature continued unchanged
// until the real fix (#358, e2e run serialization). Kept because it costs
// nothing — Supavisor emulates prepared statements on the transaction pooler
// anyway (Supabase FAQ + supavisor#239) — and reverting would re-introduce a
// variable for no measured gain. See docs/strategy-db-transactions.md.
//
// `max_pipeline: 1` — postgres v4 pipelines queries onto busy connections, and
// pipelined queries hang behind Supavisor's transaction pooler before 2.10
// (porsager/postgres#1297; the README recommends this setting for that case).
// We can't confirm which Supavisor version hosted Supabase runs.
// `fetch_types: false` — the pool's own type-load query bypasses
// `max_pipeline` (v4 `src/pool.js`), so an app query could pipeline behind it
// on every cold start. Our only array column, `keywords text[]`, is a built-in
// type, so the type load buys nothing.
// `query_timeout` (seconds, connection wait included) turns any remaining hang
// into a QUERY_TIMEOUT error and a reconnect.
const client =
  globalThis.__pgClient ??
  postgres(connectionString, { prepare: false, max_pipeline: 1, fetch_types: false, query_timeout: 30 });
if (process.env.NODE_ENV !== "production") {
  globalThis.__pgClient = client;
}

export const db = drizzle(client);
