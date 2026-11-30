// Hono's typed responses discriminate success on `ok`; this is the JSON body
// of the variants that can be OK.
type OkBody<R> = R extends { ok: false } ? never : R extends { json(): Promise<infer T> } ? T : never;

// The JSON body of an OK response. Any other response throws an Error whose
// message is `messages[code]` for the API's error code, else the API's own
// error text, else `fallback`. A separate module from @/lib/api so a test that
// mocks the RPC client keeps this.
export const readJson = async <R extends { ok: boolean; json(): Promise<unknown> }>(
  res: R,
  fallback: string,
  messages: Record<string, string> = {},
): Promise<OkBody<R>> => {
  if (res.ok) return (await res.json()) as OkBody<R>;
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
  const code = typeof body?.error === "string" ? body.error : undefined;
  throw new Error((code && messages[code]) || code || fallback);
};
