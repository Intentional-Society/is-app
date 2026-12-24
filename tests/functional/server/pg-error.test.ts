import { sql } from "drizzle-orm";
import postgres from "postgres";
import { expect, it } from "vitest";

import { db } from "@/server/db";
import { pgError } from "@/server/pg-error";

it("reads the Postgres error behind a failed query", async () => {
  const failure = await db.execute(sql`select 1 / 0`).catch((err: unknown) => err);
  expect(pgError(failure)?.code).toBe("22012");
});

// Drizzle doesn't wrap what a transaction's BEGIN or COMMIT raises.
it("reads one that arrives unwrapped", () => {
  const error = Object.assign(new postgres.PostgresError("deadlock detected"), { code: "40P01" });
  expect(pgError(error)?.code).toBe("40P01");
});

it("is undefined for any other error", () => {
  expect(pgError(new Error("nope", { cause: new TypeError("nope") }))).toBeUndefined();
  expect(pgError("nope")).toBeUndefined();
});
