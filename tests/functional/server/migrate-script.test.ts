import { spawnSync } from "node:child_process";
import postgres from "postgres";
import { afterAll, beforeAll, expect, it } from "vitest";

// Runs scripts/migrate.mjs against a database of its own.
const name = `migrate_test_${process.pid}`;
const quiet = { max: 1, onnotice: () => {} };
const url = new URL(process.env.DATABASE_URL ?? "");
const server = postgres(url.href, quiet);
url.pathname = `/${name}`;

const migrate = () =>
  spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: url.href, MIGRATE_VERBOSE: "1" },
    encoding: "utf8",
  });

beforeAll(async () => {
  await server`create database ${server(name)}`;
});
afterAll(async () => {
  await server`drop database if exists ${server(name)} with (force)`;
  await server.end();
});

it("applies every migration, and fails when one doesn't take", async () => {
  const db = postgres(url.href, quiet);
  // Supabase's own table, which the migrations refer to.
  await db`create schema auth`;
  await db`create table auth.users (id uuid primary key, encrypted_password text)`;
  expect(migrate()).toMatchObject({ status: 0 });

  // Drizzle skips a migration older than the newest one recorded, and says nothing.
  await db`delete from drizzle.__drizzle_migrations where id = 5`;
  await db.end();
  const skipped = migrate();
  expect(skipped.stderr).toContain("1 migration(s) did not persist");
  expect(skipped.status).not.toBe(0);
});
