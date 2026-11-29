// Buttondown API client.
//
// See docs/design-buttondown.md for the integration design and
// https://docs.buttondown.com/api-introduction for the API itself.
//
// The client deliberately has a small surface: read one subscriber
// (by id or email), create one, update one. Tag and email writes both
// flow through updateSubscriber — a PATCH with `tags` does a full
// overwrite of the tag array, which is exactly what the sync's
// authoritative first-profile-save path wants.
//
// The write-vs-dry-run gate lives at this layer: the client is
// constructed with `write: boolean` and every mutation method either
// performs the real call (write=true) or returns a DryRunOutcome
// describing what it would have done (write=false). Reads are not
// gated — they only inform decisions and never change Buttondown
// state.

const BUTTONDOWN_BASE_URL = "https://api.buttondown.com/v1";

// RFC 6761 reserves `.test`, `.example`, `.invalid`, `.localhost` for
// non-routable use; RFC 6762 reserves `.local` for multicast DNS. None
// of these can be the right-hand side of a real, deliverable email
// address — so an input matching them is, by construction, a test
// fixture that must never reach Buttondown. Defense in depth on top
// of the env-key + workflow-trigger gates: the client refuses these
// at the wire, and the sync skips them per-profile.
const RESERVED_EMAIL_TLDS = [".local", ".test", ".invalid", ".example", ".localhost"];

export const isReservedTestEmail = (input: string): boolean => {
  const at = input.lastIndexOf("@");
  // No `@` means the input is a subscriber id, not an email — the
  // getSubscriber overload accepts both. Real Buttondown ids never
  // end in a reserved TLD, so passthrough is safe.
  if (at < 0) return false;
  const host = input.slice(at + 1).toLowerCase();
  return RESERVED_EMAIL_TLDS.some((tld) => host === tld.slice(1) || host.endsWith(tld));
};

// Lifecycle state of a Buttondown subscriber: regular (active),
// premium (paid), unactivated (pending confirmation), unsubscribed,
// removed.
export type ButtondownSubscriberType = "regular" | "premium" | "unactivated" | "unsubscribed" | "removed";

// Minimal projection of the subscriber object — only the fields the
// sync reads. The API returns more, all ignored by us.
//
// `metadata` is Buttondown's open key-value blob on a subscriber. We
// read it back so the cron can detect drift in the one key we write
// (`name`); we never enumerate or depend on the others, but they must
// survive every write — see the merge note on UpdateSubscriberInput.
export type ButtondownSubscriber = {
  id: string;
  email_address: string;
  type: ButtondownSubscriberType;
  tags: string[];
  metadata?: Record<string, string>;
};

export type CreateSubscriberInput = {
  email_address: string;
  tags: string[];
  // Buttondown's default behavior on POST /subscribers is to send a
  // double-opt-in confirmation email. Pass "regular" to bypass that
  // when the caller can vouch for the email — which is everywhere we
  // create subscribers (program membership is the consent act). See
  // docs.buttondown.com — "API-driven subscriber creation."
  type?: ButtondownSubscriberType;
  metadata?: Record<string, string>;
};

export type UpdateSubscriberInput = {
  tags?: string[];
  email_address?: string;
  type?: ButtondownSubscriberType;
  // Whole-blob: a PATCH carrying `metadata` sets the entire metadata
  // object. The sync never sends a partial — every name write reads
  // the subscriber first and PATCHes `{ ...existing, name }`, so
  // other keys are preserved regardless of whether Buttondown merges
  // or replaces server-side. See docs/design-buttondown.md.
  metadata?: Record<string, string>;
};

// Identity of the API key's owning newsletter, returned by
// `GET /v1/accounts/me`. Single object, not a list — every key
// resolves to exactly one newsletter, and the username uniquely
// identifies it. Used by the test scaffolding to refuse to run
// if a key has been swapped to point at the wrong newsletter
// (the most common .env.prod accident).
export type ButtondownAccount = {
  username: string;
};

// Sentinel returned from mutation methods when the client is in
// dry-run mode. Carries the payload that would have been sent so the
// caller can log a faithful "would have done X" record without a
// separate code path.
export type DryRunOutcome<T extends "create" | "update" | "delete"> = T extends "create"
  ? { dryRun: true; intent: "create"; payload: CreateSubscriberInput }
  : T extends "update"
    ? { dryRun: true; intent: "update"; payload: { id: string; patch: UpdateSubscriberInput } }
    : { dryRun: true; intent: "delete"; payload: { id: string } };

export const isDryRunOutcome = <T extends "create" | "update" | "delete">(
  result: ButtondownSubscriber | undefined | DryRunOutcome<T>,
): result is DryRunOutcome<T> =>
  typeof result === "object" && result !== null && "dryRun" in result && result.dryRun === true;

export class ButtondownApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "ButtondownApiError";
  }
}

// Projects a parsed response onto the fields we declare. The API returns
// many more (creation_date, secondary_id, notes, source, utm_*, …); the
// fake stores only these, so projecting at the client boundary is what
// lets the fake-vs-real replay deep-equal pass. `metadata` is carried only
// when Buttondown returns a blob; absent or null leaves the field off (it
// reads safely as `subscriber.metadata?.name`).
const projectSubscriber = (raw: unknown): ButtondownSubscriber => {
  const { id, email_address, type, tags, metadata } = raw as ButtondownSubscriber;
  return { id, email_address, type, tags, ...(metadata ? { metadata } : {}) };
};

export interface ButtondownClient {
  /**
   * Fetch every subscriber, following Buttondown's cursor pagination
   * (`next` URLs) until exhausted. Returns a flat array; intended for
   * the daily reconciler and the bootstrap script so they can do one
   * paginated round-trip and then iterate profiles against a local map
   * instead of doing one GET per profile.
   */
  listSubscribers(): Promise<ButtondownSubscriber[]>;
  /**
   * Identify the key's owning newsletter. `GET /v1/accounts/me`
   * returns a single object with the newsletter's username and the
   * owner's email. Used by the test scaffolding to refuse to run
   * if the key has been swapped.
   */
  getAccount(): Promise<ButtondownAccount>;
  /**
   * Single-shot lookup by id or email. Returns null on 404. Used by
   * the inline first-profile-save hook, where pre-listing the whole
   * audience would be wasteful.
   */
  getSubscriber(idOrEmail: string): Promise<ButtondownSubscriber | null>;
  /** A duplicate email surfaces as a 400 ButtondownApiError (Buttondown's `email_already_exists`). */
  createSubscriber(input: CreateSubscriberInput): Promise<ButtondownSubscriber | DryRunOutcome<"create">>;
  updateSubscriber(id: string, patch: UpdateSubscriberInput): Promise<ButtondownSubscriber | DryRunOutcome<"update">>;
  /**
   * Delete a subscriber by id. The cron and inline paths never call
   * this — it exists for the manual probe sequence and for the
   * seed-fixtures script's empty-then-seed cycle. Returns void on
   * success; throws on 404 or other non-2xx.
   */
  deleteSubscriber(id: string): Promise<undefined | DryRunOutcome<"delete">>;
}

/**
 * One log line per HTTP call. Emitted from the client whenever a
 * `logger` is provided in the config — that gives the runner a place
 * to forward this into Axiom without coupling the client to next-axiom.
 * `path` is the path portion only (no query string, no host), so an
 * Axiom panel can group by it.
 */
export type ButtondownHttpLogEvent = {
  method: string;
  path: string;
  status: number;
  durationMs: number;
  // Present on 429s when Buttondown returns the standard hint.
  retryAfter?: string;
};

export type ButtondownClientConfig = {
  apiKey: string;
  write: boolean;
  // Override fetch for testing; defaults to the global fetch.
  fetcher?: typeof fetch;
  // Optional per-request telemetry sink. Constructed by the runner
  // for prod paths; tests typically leave it unset.
  logger?: (event: ButtondownHttpLogEvent) => void;
  // Lets the manual record/seed scripts reach the api-tests
  // newsletter's @fixture.test audience past the reserved-email guard
  // below. Their safety is the per-newsletter key scope +
  // assertTestNewsletter, not this guard; every prod path leaves it
  // false. See docs/design-buttondown.md Appendix A.
  allowReservedTestEmails?: boolean;
};

export const createButtondownClient = (config: ButtondownClientConfig): ButtondownClient => {
  const fetcher = config.fetcher ?? fetch;

  // One API call, timed and logged. `target` is a path under the base URL,
  // or an absolute `next` URL from pagination.
  const send = async (method: string, target: string, body?: unknown): Promise<Response> => {
    const url = target.startsWith("http") ? target : `${BUTTONDOWN_BASE_URL}${target}`;
    // Defense-in-depth: pagination follows `next` URLs from Buttondown's
    // response body. Refuse to forward our Authorization header anywhere
    // outside Buttondown's API in case that field ever points elsewhere.
    // The trailing slash anchors the hostname boundary so a lookalike host
    // (api.buttondown.com.evil.com) can't match.
    if (!url.startsWith(`${BUTTONDOWN_BASE_URL}/`)) {
      throw new ButtondownApiError(0, `Refusing to fetch URL outside Buttondown: ${url}`);
    }
    const start = Date.now();
    const res = await fetcher(url, {
      method,
      // Per https://docs.buttondown.com/api-introduction the auth scheme is
      // literally the word "Token", not "Bearer".
      headers: { Authorization: `Token ${config.apiKey}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // The base URL is constant, so the path alone groups by endpoint in Axiom.
    const retryAfter = res.status === 429 ? res.headers.get("retry-after") : null;
    config.logger?.({
      method,
      path: url.slice(BUTTONDOWN_BASE_URL.length),
      status: res.status,
      durationMs: Date.now() - start,
      ...(retryAfter !== null ? { retryAfter } : {}),
    });
    return res;
  };

  // Throws on a non-2xx answer, with the response text for the logs.
  const ok = async (res: Response, what: string): Promise<Response> => {
    if (res.ok) return res;
    const detail = await res.text().catch(() => "");
    throw new ButtondownApiError(res.status, `${what}: ${res.status} ${detail}`);
  };
  const json = async (method: string, target: string, what: string, body?: unknown): Promise<unknown> =>
    (await ok(await send(method, target, body), what)).json();

  const refuseReserved = (email: string | undefined, verb: string) => {
    if (email !== undefined && !config.allowReservedTestEmails && isReservedTestEmail(email)) {
      throw new ButtondownApiError(0, `Refusing to ${verb} reserved-TLD email: ${email}`);
    }
  };

  return {
    async listSubscribers() {
      // `next` comes back as a full absolute URL, null on the last page.
      const all: ButtondownSubscriber[] = [];
      let next: string | null = "/subscribers";
      while (next !== null) {
        const page = (await json("GET", next, "GET subscribers")) as { results: unknown[]; next: string | null };
        all.push(...page.results.map(projectSubscriber));
        next = page.next;
      }
      return all;
    },

    async getAccount() {
      const { username } = (await json("GET", "/accounts/me", "GET account")) as ButtondownAccount;
      return { username };
    },

    async getSubscriber(idOrEmail) {
      refuseReserved(idOrEmail, "query");
      // The endpoint takes an id or an email in the same slot; encoding keeps
      // the "+" and "/" an email can carry from breaking routing.
      const res = await send("GET", `/subscribers/${encodeURIComponent(idOrEmail)}`);
      if (res.status === 404) return null;
      return projectSubscriber(await (await ok(res, "GET subscriber")).json());
    },

    async createSubscriber(input) {
      refuseReserved(input.email_address, "create");
      if (!config.write) return { dryRun: true, intent: "create", payload: input };
      return projectSubscriber(await json("POST", "/subscribers", "POST subscriber", input));
    },

    async updateSubscriber(id, patch) {
      refuseReserved(patch.email_address, "set");
      if (!config.write) return { dryRun: true, intent: "update", payload: { id, patch } };
      return projectSubscriber(
        await json("PATCH", `/subscribers/${encodeURIComponent(id)}`, "PATCH subscriber", patch),
      );
    },

    async deleteSubscriber(id) {
      if (!config.write) return { dryRun: true, intent: "delete", payload: { id } };
      // 204 No Content is the documented success; any 2xx is tolerated.
      await ok(await send("DELETE", `/subscribers/${encodeURIComponent(id)}`), "DELETE subscriber");
    },
  };
};

// The in-memory fake client the tests use lives at
// tests/functional/server/buttondown-fake.ts, outside the src/ tree.
