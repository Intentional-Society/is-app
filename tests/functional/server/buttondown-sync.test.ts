import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ButtondownSubscriber } from "@/server/buttondown";
import {
  buildSubscriberLookup,
  runButtondownSync,
  type SyncLogEvent,
  type UnsubscribeAlert,
} from "@/server/buttondown-sync";
import { db } from "@/server/db";
import { profilePrograms } from "@/server/schema";

import { createFakeButtondownClient } from "./buttondown-fake";
import { cleanup, createProgram, createUser, subscriberIdOf } from "./helpers";

const sampleSubscriber = (
  over: Partial<ButtondownSubscriber> & { id: string; email_address: string },
): ButtondownSubscriber => ({ type: "regular", tags: [], ...over });

// One member's world: a profile with `email` (saved unless `saved` is false:
// the sync creates subscribers only for saved profiles), enrolled in a
// program tagged `tag` ("weekly" unless given; null for an untagged program),
// other programs managing `alsoManaged`, and a fake client holding `existing`
// with the member's email unless it says otherwise.
//
// `run` scopes the sync to this member alone. Without that, parallel test
// files race on the shared dev DB: the reconciler picks up other workers'
// profiles, writes their `buttondownSubscriberId`, and the membership-join
// query sometimes returns nothing for this worker's profile. So every effect
// the client records is this member's.
const arrange = async (
  email: string,
  opts: {
    saved?: boolean;
    hidden?: boolean;
    displayName?: string | null;
    subscriberId?: string;
    tag?: string | null;
    slug?: string;
    archived?: boolean;
    enrolled?: boolean;
    left?: boolean;
    alsoManaged?: string[];
    existing?: Partial<ButtondownSubscriber> & { id: string };
    write?: boolean;
  } = {},
) => {
  const profileId = await createUser({
    email,
    hidden: opts.hidden,
    displayName: opts.displayName,
    buttondownSubscriberId: opts.subscriberId,
    lastUpdatedProfile: opts.saved === false ? null : new Date(),
  });
  if (opts.enrolled !== false) {
    const programId = await createProgram({
      buttondownTag: opts.tag === undefined ? "weekly" : opts.tag,
      slug: opts.slug,
      archivedAt: opts.archived ? new Date() : null,
    });
    await db.insert(profilePrograms).values({ profileId, programId, leftAt: opts.left ? new Date() : null });
  }
  for (const buttondownTag of opts.alsoManaged ?? []) await createProgram({ buttondownTag });

  const write = opts.write ?? true;
  const client = createFakeButtondownClient({
    write,
    initialSubscribers: opts.existing ? [sampleSubscriber({ email_address: email, ...opts.existing })] : [],
  });
  const events: SyncLogEvent[] = [];
  const alerts: UnsubscribeAlert[] = [];
  const run = () =>
    runButtondownSync({
      client,
      runId: "r",
      write,
      scopeProfileIds: [profileId],
      log: (e) => events.push(e),
      raiseUnsubscribeAlert: (a) => alerts.push(a),
    });
  const tagsOf = async (idOrEmail: string) => (await client.getSubscriber(idOrEmail))?.tags.sort();
  return { profileId, client, events, alerts, run, tagsOf };
};

describe("runButtondownSync (daily reconciler)", () => {
  afterEach(cleanup);

  it("creates a subscriber when none exists, with isweb-member + new tags", async () => {
    const { profileId, client, events, run } = await arrange("alice@example.com");
    await run();

    expect(client.effects).toEqual([
      expect.objectContaining({
        kind: "create",
        input: expect.objectContaining({ email_address: "alice@example.com", tags: ["weekly", "isweb-member", "new"] }),
        dryRun: false,
      }),
    ]);
    expect(await subscriberIdOf(profileId)).not.toBeNull();
    expect(events.find((e) => e.action === "subscriber-created")).toBeDefined();
  });

  it("PATCHes a subscribed person's tags when the managed set has drifted", async () => {
    // Managed universe: {"weekly", "monthly"}. Bob is in "weekly" only.
    const { client, run, tagsOf } = await arrange("bob@example.com", {
      alsoManaged: ["monthly"],
      existing: { id: "sub_bob", tags: ["monthly", "human-set", "isweb-member"] },
    });
    await run();

    expect(client.effects.map((e) => e.kind)).toEqual(["update"]);
    // monthly stripped; weekly added; non-managed tags preserved.
    expect(await tagsOf("sub_bob")).toEqual(["human-set", "isweb-member", "weekly"]);
  });

  it("leaves non-managed tags alone and produces no PATCH when already current", async () => {
    const { client, run } = await arrange("carol@example.com", {
      subscriberId: "sub_carol",
      existing: { id: "sub_carol", tags: ["weekly", "vip", "donor-2025", "isweb-member"] },
    });
    await run();
    expect(client.effects).toHaveLength(0);
  });

  it("strips a tag when its program is archived (archived drops out of the desired set)", async () => {
    const { run, tagsOf } = await arrange("dan@example.com", {
      subscriberId: "sub_dan",
      tag: "archived-weekly",
      archived: true,
      existing: { id: "sub_dan", tags: ["archived-weekly", "isweb-member"] },
    });
    await run();
    expect(await tagsOf("sub_dan")).toEqual(["isweb-member"]);
  });

  it("raises an unsubscribe alert and skips writes for an unsubscribed subscriber", async () => {
    // Unique slug per run — see the twin test in buttondown-first-save.
    const heldSlug = `weekly-prog-${randomUUID().slice(0, 8)}`;
    const { profileId, client, alerts, run } = await arrange("eve@example.com", {
      subscriberId: "sub_eve",
      slug: heldSlug,
      existing: { id: "sub_eve", type: "unsubscribed", tags: ["weekly"] },
    });
    await run();

    expect(client.effects).toHaveLength(0);
    expect(alerts).toEqual([
      expect.objectContaining({ profileId, email: "eve@example.com", programSlugsHeld: [heldSlug] }),
    ]);
  });

  it("raises no alert for an unsubscribed subscriber whose member holds no tagged program", async () => {
    const { alerts, run } = await arrange("eve-left@example.com", {
      subscriberId: "sub_eve_left",
      enrolled: false,
      existing: { id: "sub_eve_left", type: "unsubscribed", tags: ["weekly", "isweb-member"] },
    });
    const summary = await run();
    expect(alerts).toHaveLength(0);
    expect(summary.unsubscribedResolved).toBe(1);
  });

  it("PATCHes email when the stored subscriber id resolves but the email has changed", async () => {
    const { client, run } = await arrange("frank-new@example.com", {
      subscriberId: "sub_frank",
      existing: { id: "sub_frank", email_address: "frank-old@example.com", tags: ["weekly", "isweb-member"] },
    });
    await run();
    expect((await client.getSubscriber("sub_frank"))?.email_address).toBe("frank-new@example.com");
  });

  it("records the subscriber id on a profile we find by email lookup", async () => {
    const { profileId, run } = await arrange("gina@example.com", {
      existing: { id: "sub_gina", tags: ["weekly", "isweb-member"] },
    });
    await run();
    expect(await subscriberIdOf(profileId)).toBe("sub_gina");
  });

  it("dry-runs without writing when write=false on the client", async () => {
    const { profileId, client, run } = await arrange("henry@example.com", { write: false });
    await run();

    expect(client.effects[0]).toMatchObject({ kind: "create", dryRun: true });
    expect(await client.getSubscriber("henry@example.com")).toBeNull();
    expect(await subscriberIdOf(profileId)).toBeNull();
  });

  it.each([
    [
      "an unsaved profile (lastUpdatedProfile IS NULL)",
      { saved: false },
      "skippedUnsavedCreate",
      "skipped-unsaved-create",
    ],
    ["a hidden profile", { hidden: true }, "skippedHiddenCreate", "skipped-hidden-create"],
  ] as const)("skips create for %s not yet in Buttondown", async (_label, opts, counter, action) => {
    const { client, events, run } = await arrange(`${counter}@example.com`, opts);
    const summary = await run();

    expect(client.effects).toHaveLength(0);
    expect(summary.created).toBe(0);
    expect(summary[counter]).toBe(1);
    expect(events.find((e) => e.action === action)).toBeDefined();
  });

  // CSV-imported members carry full profile contents and memberships but
  // a null lastUpdatedProfile until they first save in the app. The
  // cutover bootstrap linked them to their pre-existing subscribers, so
  // their tags must keep following their memberships.
  it("strips a left program's tag from an unsaved profile's existing subscriber", async () => {
    const { run, tagsOf } = await arrange("imported-leaver@example.com", {
      saved: false,
      subscriberId: "sub_imported_leaver",
      tag: "gumball",
      left: true,
      existing: { id: "sub_imported_leaver", tags: ["gumball", "isweb-member"] },
    });
    const summary = await run();

    expect(await tagsOf("sub_imported_leaver")).toEqual(["isweb-member"]);
    expect(summary).toMatchObject({ scanned: 1, tagsUpdated: 1 });
  });

  it.each([
    ["an unsaved profile's subscriber found by email", { saved: false }, "skippedUnsavedCreate"],
    ["a hidden profile that already has a Buttondown subscriber", { hidden: true }, "skippedHiddenCreate"],
  ] as const)("adds a joined program's tag to %s", async (_label, opts, counter) => {
    const { run, tagsOf } = await arrange(`${counter}-joiner@example.com`, {
      ...opts,
      existing: { id: `sub_${counter}`, tags: ["isweb-member"] },
    });
    const summary = await run();

    expect(await tagsOf(`sub_${counter}`)).toEqual(["isweb-member", "weekly"]);
    expect(summary.tagsUpdated).toBe(1);
    expect(summary[counter]).toBe(0);
  });

  it("includes profiles whose only programs have no buttondownTag (catch-up creates with empty managed set)", async () => {
    const { client, run } = await arrange("jess@example.com", { tag: null });
    await run();
    expect(client.effects).toEqual([
      expect.objectContaining({ kind: "create", input: expect.objectContaining({ tags: ["isweb-member", "new"] }) }),
    ]);
  });

  // Defense in depth against an E2E or fixture user that somehow has
  // a saved profile in prod. The reconciler must skip these before
  // any client call and surface them in the summary.
  it("skips a profile whose email ends in a reserved TLD", async () => {
    const { profileId, client, events, run } = await arrange("sweep-test@testfake.local");
    const summary = await run();

    expect(client.effects).toHaveLength(0);
    expect(summary).toMatchObject({ skippedReservedEmail: 1, created: 0 });
    expect(events).toContainEqual({
      action: "skipped-reserved-email",
      runId: "r",
      profileId,
      email: "sweep-test@testfake.local",
    });
  });

  describe("metadata.name", () => {
    const named = (n: string, displayName: string | null, metadata?: Record<string, string>) =>
      arrange(`name-${n}@example.com`, {
        displayName,
        subscriberId: `sub_name_${n}`,
        existing: { id: `sub_name_${n}`, tags: ["weekly", "isweb-member"], ...(metadata ? { metadata } : {}) },
      });

    it("backfills a missing metadata.name without rewriting tags", async () => {
      // Tags already current → the only diff is the absent metadata.name.
      const { client, events, run } = await named("a", "Alan Turing");
      const summary = await run();

      expect(client.effects).toHaveLength(1);
      // Metadata-only PATCH: tags weren't part of the diff.
      expect(client.effects[0]).toMatchObject({ kind: "update", patch: { metadata: { name: "Alan Turing" } } });
      expect(client.effects[0]).not.toHaveProperty("patch.tags");
      expect(summary).toMatchObject({ nameUpdated: 1, tagsUpdated: 0 });
      expect(events.find((e) => e.action === "name-updated")).toMatchObject({ from: null, to: "Alan Turing" });
      expect((await client.getSubscriber("sub_name_a"))?.metadata).toEqual({ name: "Alan Turing" });
    });

    it("repairs a drifted metadata.name and preserves a second metadata key", async () => {
      const { client, run } = await named("b", "Katherine Johnson", { name: "Old Name", external_id: "crm-7" });
      expect((await run()).nameUpdated).toBe(1);
      // name repaired; external_id untouched (merge-preserving write).
      expect((await client.getSubscriber("sub_name_b"))?.metadata).toEqual({
        name: "Katherine Johnson",
        external_id: "crm-7",
      });
    });

    it("never blanks an existing metadata.name when the display name is empty", async () => {
      const { client, run } = await named("c", null, { name: "Keep Me" });
      expect(await run()).toMatchObject({ nameUpdated: 0, unchanged: 1 });
      expect(client.effects).toHaveLength(0);
      expect((await client.getSubscriber("sub_name_c"))?.metadata).toEqual({ name: "Keep Me" });
    });

    it("leaves metadata.name alone when it already matches the display name", async () => {
      const { client, run } = await named("d", "Exact Match", { name: "Exact Match" });
      expect((await run()).nameUpdated).toBe(0);
      expect(client.effects).toHaveLength(0);
    });

    it("folds a name repair and a tag change into a single PATCH", async () => {
      // "monthly" is in the managed universe but not desired → a tag drop.
      const { client, run } = await arrange("name-e@example.com", {
        displayName: "Combined Edit",
        subscriberId: "sub_name_e",
        alsoManaged: ["monthly"],
        existing: { id: "sub_name_e", tags: ["monthly", "isweb-member"], metadata: { name: "Stale Name" } },
      });
      expect(await run()).toMatchObject({ tagsUpdated: 1, nameUpdated: 1 });

      expect(client.effects).toHaveLength(1); // one PATCH carrying both changes
      const eff = client.effects[0];
      expect(eff).toMatchObject({ kind: "update", patch: { metadata: { name: "Combined Edit" } } });
      if (eff.kind === "update") expect(eff.patch.tags?.sort()).toEqual(["isweb-member", "weekly"]);
      expect((await client.getSubscriber("sub_name_e"))?.metadata).toEqual({ name: "Combined Edit" });
    });
  });
});

// buildSubscriberLookup picks the right strategy based on whether
// the caller passed a profile scope. The broad daily reconciler
// gets a single listSubscribers preload (cheap when the audience is
// mostly correct); the inline per-profile resync gets the legacy
// per-profile getSubscriber path (cheap when only one row matters).
//
// These are pure-function tests against a stub client — no DB —
// because the broad path is impossible to exercise hermetically
// through runButtondownSync under parallel-file vitest: an
// unscoped run reads every profile in the shared dev DB and races
// other workers. Asserting the strategy at the helper level keeps
// the test deterministic.
describe("buildSubscriberLookup", () => {
  const sub = sampleSubscriber;
  const makeSpyClient = (subscribers: ButtondownSubscriber[]) => ({
    listSubscribers: vi.fn(async () => subscribers),
    getSubscriber: vi.fn(
      async (idOrEmail: string) =>
        subscribers.find((s) => s.id === idOrEmail || s.email_address.toLowerCase() === idOrEmail.toLowerCase()) ??
        null,
    ),
  });

  it("broad path: lists subscribers once and serves all lookups from the in-memory map", async () => {
    const subs = [
      sub({ id: "sub_a", email_address: "alpha@example.com" }),
      sub({ id: "sub_b", email_address: "beta@example.com" }),
    ];
    const client = makeSpyClient(subs);
    const lookup = await buildSubscriberLookup(client as never, undefined);

    expect(client.listSubscribers).toHaveBeenCalledTimes(1);
    expect(client.getSubscriber).not.toHaveBeenCalled();

    // Lookups consult the cached map — no further HTTP.
    const byId = await lookup({ email: "irrelevant@example.com", buttondownSubscriberId: "sub_a" });
    expect(byId?.id).toBe("sub_a");
    const byEmail = await lookup({ email: "beta@example.com", buttondownSubscriberId: null });
    expect(byEmail?.id).toBe("sub_b");
    const missing = await lookup({ email: "nobody@example.com", buttondownSubscriberId: null });
    expect(missing).toBeNull();

    expect(client.getSubscriber).not.toHaveBeenCalled();
    expect(client.listSubscribers).toHaveBeenCalledTimes(1);
  });

  it("broad path: stale stored subscriberId falls back to the email index", async () => {
    const subs = [sub({ id: "sub_real", email_address: "carla@example.com" })];
    const client = makeSpyClient(subs);
    const lookup = await buildSubscriberLookup(client as never, undefined);

    const found = await lookup({
      email: "carla@example.com",
      buttondownSubscriberId: "sub_stale_that_no_longer_exists",
    });
    expect(found?.id).toBe("sub_real");
  });

  it("scoped path: never calls listSubscribers; does per-profile getSubscriber", async () => {
    const subs = [sub({ id: "sub_only", email_address: "solo@example.com" })];
    const client = makeSpyClient(subs);
    const lookup = await buildSubscriberLookup(client as never, ["p1"]);

    expect(client.listSubscribers).not.toHaveBeenCalled();

    const found = await lookup({ email: "solo@example.com", buttondownSubscriberId: "sub_only" });
    expect(found?.id).toBe("sub_only");
    // id-first, no email fallback when id resolves.
    expect(client.getSubscriber).toHaveBeenCalledTimes(1);
    expect(client.getSubscriber).toHaveBeenCalledWith("sub_only");
  });
});
