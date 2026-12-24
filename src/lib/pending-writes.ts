// Requests that change server state and haven't answered yet. Unloading the
// document makes the browser drop them, and one still sending (an avatar
// upload) never reaches the server, so FreshLink holds back its full load
// until every write has been answered (docs/strategy-deployment.md). After the
// answer, a full load skips only client follow-up code, which the fresh page
// rebuilds from server state. Every browser write goes through trackedFetch:
// apiClient, the Supabase browser client, and the avatar uploader's form posts.
let pending = 0;

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const hasPendingWrites = (): boolean => pending > 0;

// The browser rejects with its own words, such as "Failed to fetch", when no
// response came.
const send: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, init);
  } catch (err) {
    if (!(err instanceof TypeError)) throw err;
    throw new Error("Couldn't reach the server. Check your connection and try again.", { cause: err });
  }
};

// fetch, counting a write from the call until its response (or failure)
// arrives. Without a response it throws an Error whose message can be shown.
export const trackedFetch: typeof fetch = async (input, init) => {
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (READ_METHODS.has(method)) return send(input, init);
  pending++;
  try {
    return await send(input, init);
  } finally {
    pending--;
  }
};
