import postgres from "postgres";

// The Postgres error behind a failed query, or undefined for any other error.
// Drizzle throws its own error with the driver's as `cause`; a transaction's
// BEGIN and COMMIT aren't wrapped, so theirs arrives as is.
export const pgError = (err: unknown): postgres.PostgresError | undefined => {
  const error = err instanceof Error ? (err.cause ?? err) : undefined;
  return error instanceof postgres.PostgresError ? error : undefined;
};
