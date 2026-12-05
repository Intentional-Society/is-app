// Requests that change server state and haven't answered yet. Unloading the
// document makes the browser drop them: one still sending (an avatar upload)
// never reaches the server, and one the server already has loses its
// response, so code waiting on it never runs. FreshLink holds back its full
// load while any is pending (docs/strategy-deployment.md). Every browser write
// goes through trackedFetch: apiClient, the Supabase browser client, and the
// avatar uploader's form posts.
let pending = 0;

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const hasPendingWrites = (): boolean => pending > 0;

// fetch, counting a write from the call until its response (or failure)
// arrives.
export const trackedFetch: typeof fetch = async (input, init) => {
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (READ_METHODS.has(method)) return fetch(input, init);
  pending++;
  try {
    return await fetch(input, init);
  } finally {
    pending--;
  }
};
