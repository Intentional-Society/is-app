import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ButtondownAccount,
  ButtondownApiError,
  type ButtondownClientConfig,
  type ButtondownSubscriber,
  createButtondownClient,
  isDryRunOutcome,
  isReservedTestEmail,
} from "@/server/buttondown";

import { createFakeButtondownClient } from "./buttondown-fake";

// A realistic-shape subscriber response. Only the fields the client
// projects are asserted on; the API returns more that we ignore.
const sampleSubscriber: ButtondownSubscriber = {
  id: "sub_abc123",
  email_address: "alice@example.com",
  type: "regular",
  tags: ["weekly-updates", "isweb-member"],
};

const BASE = "https://api.buttondown.com/v1";

// A real client over a fake wire that answers each call with the next of
// `responses` ([status, body]; a null body is an empty 204-style reply).
// Defaults to write mode and one 200 sampleSubscriber reply.
const clientWith = (
  responses: [status: number, body: unknown][] = [[200, sampleSubscriber]],
  config: Partial<ButtondownClientConfig> = {},
) => {
  const fetcher = vi.fn<typeof fetch>(async () => {
    const next = responses.shift();
    if (!next) throw new Error("fake wire: out of responses");
    const [status, body] = next;
    if (body === null) return new Response(null, { status });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  });
  return { fetcher, client: createButtondownClient({ apiKey: "k", write: true, fetcher, ...config }) };
};

const headersOf = (fetcher: ReturnType<typeof clientWith>["fetcher"], call = 0) =>
  fetcher.mock.calls[call][1]?.headers as Record<string, string>;
const bodyOf = (fetcher: ReturnType<typeof clientWith>["fetcher"]) =>
  JSON.parse(fetcher.mock.calls[0][1]?.body as string);

describe("createButtondownClient", () => {
  describe("listSubscribers", () => {
    it("follows `next` URLs to drain every page", async () => {
      const { fetcher, client } = clientWith(
        [
          [200, { results: [sampleSubscriber], next: `${BASE}/subscribers?cursor=2` }],
          [200, { results: [{ ...sampleSubscriber, id: "sub_def456" }], next: `${BASE}/subscribers?cursor=3` }],
          [200, { results: [{ ...sampleSubscriber, id: "sub_ghi789" }], next: null }],
        ],
        { apiKey: "secret123" },
      );

      const got = await client.listSubscribers();
      expect(got[0]).toEqual(sampleSubscriber);
      expect(got.map((s) => s.id)).toEqual(["sub_abc123", "sub_def456", "sub_ghi789"]);
      // First call hits the relative path; subsequent calls use the
      // absolute next URL Buttondown handed back, with the Token header.
      expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
        `${BASE}/subscribers`,
        `${BASE}/subscribers?cursor=2`,
        `${BASE}/subscribers?cursor=3`,
      ]);
      for (const call of [0, 1, 2]) expect(headersOf(fetcher, call).Authorization).toBe("Token secret123");
    });

    it("throws on a non-2xx page response", async () => {
      const { client } = clientWith([[500, "boom"]]);
      await expect(client.listSubscribers()).rejects.toBeInstanceOf(ButtondownApiError);
    });
  });

  describe("getSubscriber", () => {
    it("returns the subscriber on 200, with the 'Token <key>' auth header (not Bearer)", async () => {
      const { fetcher, client } = clientWith(undefined, { apiKey: "secret123" });
      expect(await client.getSubscriber("alice@example.com")).toEqual(sampleSubscriber);
      expect(headersOf(fetcher).Authorization).toBe("Token secret123");
    });

    it("returns null on 404 (subscriber missing)", async () => {
      const { client } = clientWith([[404, { detail: "Not found." }]]);
      expect(await client.getSubscriber("missing@example.com")).toBeNull();
    });

    it("throws ButtondownApiError on other non-2xx", async () => {
      const { client } = clientWith([[500, "boom"]]);
      await expect(client.getSubscriber("alice@example.com")).rejects.toBeInstanceOf(ButtondownApiError);
    });

    it("URL-encodes the id-or-email path segment", async () => {
      const { fetcher, client } = clientWith();
      await client.getSubscriber("a+b@example.com");
      expect(fetcher.mock.calls.map(([url]) => url)).toEqual([`${BASE}/subscribers/a%2Bb%40example.com`]);
    });

    it("projects the response to the declared fields, dropping anything else", async () => {
      const extras = { creation_date: "2024-01-01T00:00:00Z", secondary_id: 12345, notes: "ignore me" };
      const { client } = clientWith([[200, { ...sampleSubscriber, ...extras, metadata: { foo: "bar" } }]]);
      // metadata is a declared field and rides through; the rest are dropped.
      expect(await client.getSubscriber("alice@example.com")).toEqual({
        ...sampleSubscriber,
        metadata: { foo: "bar" },
      });
    });

    it("omits the metadata field when the response carries none", async () => {
      const { client } = clientWith();
      const got = await client.getSubscriber("alice@example.com");
      expect(Object.keys(got ?? {}).sort()).toEqual(["email_address", "id", "tags", "type"]);
    });
  });

  describe("createSubscriber", () => {
    it("POSTs the input, `type` included, and returns the new subscriber when write=true", async () => {
      const { fetcher, client } = clientWith([[201, sampleSubscriber]]);
      const result = await client.createSubscriber({
        email_address: "alice@example.com",
        tags: ["weekly-updates", "isweb-member"],
        type: "regular",
      });
      expect(isDryRunOutcome(result)).toBe(false);
      expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/subscribers`);
      expect(fetcher.mock.calls[0][1]?.method).toBe("POST");
      expect(bodyOf(fetcher)).toMatchObject({ tags: ["weekly-updates", "isweb-member"], type: "regular" });
    });

    it("returns a DryRunOutcome and makes no network call when write=false", async () => {
      const { fetcher, client } = clientWith(undefined, { write: false });
      const result = await client.createSubscriber({ email_address: "alice@example.com", tags: ["weekly-updates"] });
      expect(result).toMatchObject({ dryRun: true, intent: "create", payload: { email_address: "alice@example.com" } });
      expect(fetcher).not.toHaveBeenCalled();
    });

    it("surfaces a duplicate email as a 400 ButtondownApiError (Buttondown's email_already_exists)", async () => {
      // Buttondown rejects a duplicate create with 400 email_already_exists,
      // not 409 — see Appendix A probe 10's gold. The sync's get-before-create
      // makes this a rare race; when it happens it throws like any other
      // non-2xx and the next cron's lookup finds the existing subscriber.
      const { client } = clientWith([[400, { code: "email_already_exists" }]]);
      await expect(client.createSubscriber({ email_address: "alice@example.com", tags: [] })).rejects.toMatchObject({
        name: "ButtondownApiError",
        status: 400,
      });
    });
  });

  describe("deleteSubscriber", () => {
    it("DELETEs and returns void on success when write=true", async () => {
      const { fetcher, client } = clientWith([[204, null]]);
      expect(await client.deleteSubscriber("sub_abc123")).toBeUndefined();
      expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/subscribers/sub_abc123`);
      expect(fetcher.mock.calls[0][1]?.method).toBe("DELETE");
    });

    it("returns a DryRunOutcome and makes no network call when write=false", async () => {
      const { fetcher, client } = clientWith(undefined, { write: false });
      expect(await client.deleteSubscriber("sub_abc123")).toEqual({
        dryRun: true,
        intent: "delete",
        payload: { id: "sub_abc123" },
      });
      expect(fetcher).not.toHaveBeenCalled();
    });

    it("throws ButtondownApiError on non-2xx (e.g., 404)", async () => {
      const { client } = clientWith([[404, { detail: "Not found." }]]);
      await expect(client.deleteSubscriber("sub_missing")).rejects.toBeInstanceOf(ButtondownApiError);
    });
  });

  describe("updateSubscriber", () => {
    it("PATCHes, `type` included, and returns the updated subscriber when write=true", async () => {
      const { fetcher, client } = clientWith([[200, { ...sampleSubscriber, type: "unsubscribed" }]]);
      const result = await client.updateSubscriber("sub_abc123", { tags: ["new-tag-only"], type: "unsubscribed" });
      expect(isDryRunOutcome(result)).toBe(false);
      expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/subscribers/sub_abc123`);
      expect(fetcher.mock.calls[0][1]?.method).toBe("PATCH");
      expect(bodyOf(fetcher)).toEqual({ tags: ["new-tag-only"], type: "unsubscribed" });
    });

    it("returns a DryRunOutcome and makes no network call when write=false", async () => {
      const { fetcher, client } = clientWith(undefined, { write: false });
      expect(await client.updateSubscriber("sub_abc123", { email_address: "new@example.com" })).toEqual({
        dryRun: true,
        intent: "update",
        payload: { id: "sub_abc123", patch: { email_address: "new@example.com" } },
      });
      expect(fetcher).not.toHaveBeenCalled();
    });
  });

  describe("getAccount", () => {
    const sampleAccount: ButtondownAccount = { username: "intentional-society-api-tests" };

    it("returns just {username} on 200, with the Token auth header", async () => {
      const { fetcher, client } = clientWith(
        [[200, { ...sampleAccount, email_address: "owner@example.com", plan: "pro" }]],
        {
          apiKey: "secret123",
        },
      );
      expect(await client.getAccount()).toStrictEqual(sampleAccount);
      expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/accounts/me`);
      expect(headersOf(fetcher).Authorization).toBe("Token secret123");
    });

    it("throws ButtondownApiError on non-2xx", async () => {
      const { client } = clientWith([[403, { detail: "permission denied" }]]);
      await expect(client.getAccount()).rejects.toBeInstanceOf(ButtondownApiError);
    });
  });

  // Wire-level guard against ever hitting Buttondown with a test
  // fixture email. RFC 6761 reserves .test/.example/.invalid/.localhost
  // and RFC 6762 reserves .local — none can be a real deliverable
  // address. The sync layer also filters these before reaching the
  // client; this is the belt-and-suspenders layer for a future caller
  // that bypasses the sync.
  describe("reserved-TLD wire guard", () => {
    type Client = ReturnType<typeof createButtondownClient>;
    const reservedCalls: [string, (client: Client) => Promise<unknown>][] = [
      ["getSubscriber", (c) => c.getSubscriber("e2e-regular@testfake.local")],
      ["createSubscriber", (c) => c.createSubscriber({ email_address: "x@fixture.test", tags: [] })],
      ["updateSubscriber", (c) => c.updateSubscriber("sub_abc123", { email_address: "x@some.invalid" })],
    ];

    it.each(reservedCalls)("%s refuses a reserved-TLD email without calling fetch", async (_name, call) => {
      const { fetcher, client } = clientWith();
      await expect(call(client)).rejects.toBeInstanceOf(ButtondownApiError);
      expect(fetcher).not.toHaveBeenCalled();
    });

    // The manual record/seed scripts opt out of the guard so they can
    // operate on the api-tests newsletter's @fixture.test audience.
    // Without this, both scripts break (and seed-fixtures empties the
    // newsletter, then can't recreate anyone). See docs Appendix A.
    it.each(reservedCalls)("%s reaches the wire for a reserved-TLD email when opted out", async (_name, call) => {
      const { fetcher, client } = clientWith(undefined, { allowReservedTestEmails: true });
      await call(client);
      expect(fetcher).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["a tags-only updateSubscriber patch", (c: Client) => c.updateSubscriber("sub_abc123", { tags: ["weekly"] })],
      // Real subscriber ids contain no `@`, so the helper bails out before
      // checking the TLD; id-keyed lookups must not be blocked.
      ["getSubscriber with a bare subscriber id", (c: Client) => c.getSubscriber("sub_abc123")],
    ])("passes %s", async (_label, call) => {
      const { fetcher, client } = clientWith();
      await call(client);
      expect(fetcher).toHaveBeenCalledTimes(1);
    });
  });
});

describe("isReservedTestEmail", () => {
  it.each([
    "a@b.local",
    "a@b.test",
    "a@b.invalid",
    "a@b.example",
    "a@localhost",
    // Case-insensitive on the host, and multi-label hosts count.
    "a@FOO.LOCAL",
    "a@foo.Test",
    "a@deep.sub.testfake.local",
  ])("is true for %s", (input) => {
    expect(isReservedTestEmail(input)).toBe(true);
  });

  it.each([
    "alice@example.com",
    "alice@gmail.com",
    "alice@intentionalsociety.org",
    // The host is `not-local.com`, which ends in `.com`, not `.local`.
    "a@not-local.com",
    // No `@` is a subscriber id, even one with a reserved-TLD-like
    // substring — the helper only looks past the last `@`.
    "sub_abc123",
    "sub-test",
  ])("is false for %s", (input) => {
    expect(isReservedTestEmail(input)).toBe(false);
  });
});

describe("createFakeButtondownClient", () => {
  let initialSub: ButtondownSubscriber;
  const seeded = (write = true) => createFakeButtondownClient({ write, initialSubscribers: [initialSub] });

  beforeEach(() => {
    initialSub = {
      id: "preexisting_1",
      email_address: "preexisting@example.com",
      type: "regular",
      tags: ["old-tag"],
      // Real Buttondown (and the fake) always return a metadata object;
      // an unset blob is `{}`, not absent. See Appendix A golds.
      metadata: {},
    };
  });

  it("finds a seeded subscriber by id or email", async () => {
    const fake = seeded();
    for (const key of ["preexisting_1", "preexisting@example.com", "PREEXISTING@example.com"]) {
      expect(await fake.getSubscriber(key)).toEqual(initialSub);
    }
    expect(await fake.getSubscriber("nope@example.com")).toBeNull();
  });

  it("creates a new subscriber and records the effect (write=true)", async () => {
    const fake = createFakeButtondownClient({ write: true });
    const result = await fake.createSubscriber({ email_address: "new@example.com", tags: ["welcome"] });
    expect(isDryRunOutcome(result)).toBe(false);
    expect(fake.effects).toEqual([expect.objectContaining({ kind: "create", dryRun: false })]);
    expect((await fake.getSubscriber("new@example.com"))?.tags).toEqual(["welcome"]);
  });

  it("records a dry-run effect and does not mutate state when write=false", async () => {
    const fake = createFakeButtondownClient({ write: false });
    const result = await fake.createSubscriber({ email_address: "new@example.com", tags: ["welcome"] });
    expect(isDryRunOutcome(result)).toBe(true);
    expect(fake.effects[0]).toMatchObject({ kind: "create", dryRun: true });
    expect(await fake.getSubscriber("new@example.com")).toBeNull();
  });

  it("rejects creates whose email already exists with a 400 ButtondownApiError", async () => {
    await expect(
      seeded().createSubscriber({ email_address: "preexisting@example.com", tags: ["x"] }),
    ).rejects.toMatchObject({ name: "ButtondownApiError", status: 400 });
  });

  it("overwrites the tag array (no merging) and flips the type on update", async () => {
    const fake = seeded();
    await fake.updateSubscriber("preexisting_1", { tags: ["completely", "different"], type: "unsubscribed" });
    expect(await fake.getSubscriber("preexisting_1")).toMatchObject({
      tags: ["completely", "different"],
      type: "unsubscribed",
    });
  });

  it("deleteSubscriber removes from the store and records an effect (write=true)", async () => {
    const fake = seeded();
    await fake.deleteSubscriber("preexisting_1");
    expect(await fake.getSubscriber("preexisting_1")).toBeNull();
    expect(fake.effects[0]).toMatchObject({ kind: "delete", id: "preexisting_1", dryRun: false });
  });

  it("deleteSubscriber records a dry-run effect without mutating when write=false", async () => {
    const fake = seeded(false);
    expect(isDryRunOutcome(await fake.deleteSubscriber("preexisting_1"))).toBe(true);
    expect(await fake.getSubscriber("preexisting_1")).toEqual(initialSub);
    expect(fake.effects[0]).toMatchObject({ kind: "delete", id: "preexisting_1", dryRun: true });
  });

  it("deleteSubscriber throws on missing id (write=true)", async () => {
    const fake = createFakeButtondownClient({ write: true });
    await expect(fake.deleteSubscriber("never_existed")).rejects.toBeInstanceOf(ButtondownApiError);
  });

  it("getAccount returns the default api-tests identity, or the override", async () => {
    expect((await createFakeButtondownClient({ write: true }).getAccount()).username).toBe(
      "intentional-society-api-tests",
    );
    const custom: ButtondownAccount = { username: "some-other" };
    expect(await createFakeButtondownClient({ write: true, account: custom }).getAccount()).toEqual(custom);
  });

  it("listSubscribers returns a snapshot of every seeded subscriber", async () => {
    const second: ButtondownSubscriber = {
      id: "preexisting_2",
      email_address: "second@example.com",
      type: "regular",
      tags: ["other"],
    };
    const fake = createFakeButtondownClient({ write: true, initialSubscribers: [initialSub, second] });

    const list = await fake.listSubscribers();
    expect(list.map((s) => s.id).sort()).toEqual(["preexisting_1", "preexisting_2"]);
    // Returned objects are independent copies — mutating the result
    // shouldn't bleed back into the fake's store.
    list[0].tags.push("mutated-after-the-fact");
    expect((await fake.getSubscriber("preexisting_1"))?.tags).toEqual(["old-tag"]);
  });
});
