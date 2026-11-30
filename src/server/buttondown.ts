// Buttondown API client. See docs/design-buttondown.md and
// https://docs.buttondown.com/api-introduction.
//
// A PATCH with `tags` overwrites the whole tag array. Mutations are gated by
// `write`: when false they return a DryRunOutcome describing the call instead.
// Reads are never gated.

const BUTTONDOWN_BASE_URL = "https://api.buttondown.com/v1";

// RFC 6761/6762 reserved TLDs: no real email ends in one, so a match is a test
// fixture. The client refuses them at the wire, on top of the env-key and
// workflow gates.
const RESERVED_EMAIL_TLDS = [".local", ".test", ".invalid", ".example", ".localhost"];

export const isReservedTestEmail = (input: string): boolean => {
  const at = input.lastIndexOf("@");
  // No `@`: a subscriber id, which getSubscriber also accepts.
  if (at < 0) return false;
  const host = input.slice(at + 1).toLowerCase();
  return RESERVED_EMAIL_TLDS.some((tld) => host === tld.slice(1) || host.endsWith(tld));
};

// regular is active, premium paid, unactivated pending confirmation.
export type ButtondownSubscriberType = "regular" | "premium" | "unactivated" | "unsubscribed" | "removed";

// The fields the sync reads. Of `metadata` the app writes only `name`, but every
// other key must survive its writes.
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
  // "regular" skips the double-opt-in email, for when the caller can vouch for
  // the address (docs.buttondown.com, "API-driven subscriber creation").
  type?: ButtondownSubscriberType;
  metadata?: Record<string, string>;
};

export type UpdateSubscriberInput = {
  tags?: string[];
  email_address?: string;
  type?: ButtondownSubscriberType;
  // The sync always sends the whole blob, `{ ...existing, name }`, so other keys
  // survive whether Buttondown merges or replaces.
  metadata?: Record<string, string>;
};

// The newsletter a key belongs to. Test scaffolding checks it to refuse a key
// pointed at the wrong newsletter.
export type ButtondownAccount = {
  username: string;
};

// What a dry-run mutation returns: the payload it would have sent.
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

// Keeps only the declared fields, so responses deep-equal the fake's in the
// fake-vs-real replay. A null `metadata` is dropped.
const projectSubscriber = (raw: unknown): ButtondownSubscriber => {
  const { id, email_address, type, tags, metadata } = raw as ButtondownSubscriber;
  return { id, email_address, type, tags, ...(metadata ? { metadata } : {}) };
};

export interface ButtondownClient {
  // Every subscriber, following the pagination, for broad runs that index the
  // audience once.
  listSubscribers(): Promise<ButtondownSubscriber[]>;
  getAccount(): Promise<ButtondownAccount>;
  // By id or email; null on 404.
  getSubscriber(idOrEmail: string): Promise<ButtondownSubscriber | null>;
  // A duplicate email throws a 400 ButtondownApiError (`email_already_exists`).
  createSubscriber(input: CreateSubscriberInput): Promise<ButtondownSubscriber | DryRunOutcome<"create">>;
  updateSubscriber(id: string, patch: UpdateSubscriberInput): Promise<ButtondownSubscriber | DryRunOutcome<"update">>;
  // Only the manual probes and the fixture-seeding script delete. Throws on 404.
  deleteSubscriber(id: string): Promise<undefined | DryRunOutcome<"delete">>;
}

// One per HTTP call. `path` excludes host and query, so Axiom can group by it.
export type ButtondownHttpLogEvent = {
  method: string;
  path: string;
  status: number;
  durationMs: number;
  // On 429s that carry the header.
  retryAfter?: string;
};

export type ButtondownClientConfig = {
  apiKey: string;
  write: boolean;
  fetcher?: typeof fetch;
  logger?: (event: ButtondownHttpLogEvent) => void;
  // Lets the manual record/seed scripts reach the test newsletter's
  // @fixture.test audience. Their safety is the per-newsletter key and
  // assertTestNewsletter; prod paths never set it. See the design doc,
  // Appendix A.
  allowReservedTestEmails?: boolean;
};

export const createButtondownClient = (config: ButtondownClientConfig): ButtondownClient => {
  const fetcher = config.fetcher ?? fetch;

  // `target` is a path under the base URL, or an absolute pagination URL.
  const send = async (method: string, target: string, body?: unknown): Promise<Response> => {
    const url = target.startsWith("http") ? target : `${BUTTONDOWN_BASE_URL}${target}`;
    // Pagination URLs come from the response body; never send the key outside
    // the API. The trailing slash blocks lookalike hosts.
    if (!url.startsWith(`${BUTTONDOWN_BASE_URL}/`)) {
      throw new ButtondownApiError(0, `Refusing to fetch URL outside Buttondown: ${url}`);
    }
    const start = Date.now();
    const res = await fetcher(url, {
      method,
      // Buttondown's auth scheme is "Token".
      headers: { Authorization: `Token ${config.apiKey}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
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
      // Encoded, since an email can carry "+" and "/".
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
      await ok(await send("DELETE", `/subscribers/${encodeURIComponent(id)}`), "DELETE subscriber");
    },
  };
};
