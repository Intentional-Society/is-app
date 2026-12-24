import postgres from "postgres";

// The Postgres error behind a failed query, or undefined for any other error.
// Drizzle throws its own error and carries the driver's as `cause`, so `code`
// (the SQLSTATE) and `constraint_name` aren't on the error a catch receives.
export const pgError = (err: unknown): postgres.PostgresError | undefined =>
  err instanceof Error && err.cause instanceof postgres.PostgresError ? err.cause : undefined;
