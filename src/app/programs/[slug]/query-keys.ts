// Shared by the server page (which prefetches into these keys) and the client
// components (whose useQuery calls read them), so the hydrated cache hits on
// mount. Kept out of the "use client" files so the server can import them.
export const programQueryKey = (slug: string) => ["programs", "by-slug", slug] as const;

// Every feature's queries about a program start with this, so joining or leaving
// refreshes them all.
export const programFeaturesQueryKey = (programId: string) => ["programs", programId] as const;
export const messageBoxQueryKey = (programId: string) =>
  [...programFeaturesQueryKey(programId), "message-box"] as const;
// The admin archive list; archiving on the program page must refresh it.
export const messageBoxArchivedQueryKey = (programId: string) =>
  ["admin", "programs", programId, "message-box-archived"] as const;
