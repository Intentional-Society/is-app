import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import type { ButtondownSubscriber } from "@/server/buttondown";
import { runFirstProfileSaveSync, type UnsubscribeAlert } from "@/server/buttondown-sync";
import { db } from "@/server/db";
import { profilePrograms, profiles } from "@/server/schema";

import { createFakeButtondownClient } from "./buttondown-fake";
import { cleanup, createProgram, createUser } from "./helpers";

const subscriberIdOf = async (profileId: string) =>
  (
    await db
      .select({ buttondownSubscriberId: profiles.buttondownSubscriberId })
      .from(profiles)
      .where(eq(profiles.id, profileId))
  )[0].buttondownSubscriberId;

// A saved member with `email`, enrolled in a program tagged "weekly" unless
// `enrolled` is false, and a fake client holding `existing` (its email is
// the member's) when given. `run` fires the hook for that member.
const arrange = async (
  email: string,
  opts: {
    displayName?: string;
    hidden?: boolean;
    enrolled?: boolean;
    slug?: string;
    existing?: Omit<ButtondownSubscriber, "email_address">;
    write?: boolean;
  } = {},
) => {
  const profileId = await createUser({
    email,
    displayName: opts.displayName,
    hidden: opts.hidden,
    lastUpdatedProfile: new Date(),
  });
  if (opts.enrolled !== false) {
    const programId = await createProgram({ buttondownTag: "weekly", ...(opts.slug ? { slug: opts.slug } : {}) });
    await db.insert(profilePrograms).values({ profileId, programId });
  }
  const client = createFakeButtondownClient({
    write: opts.write ?? true,
    initialSubscribers: opts.existing ? [{ ...opts.existing, email_address: email }] : [],
  });
  const alerts: UnsubscribeAlert[] = [];
  const run = () => runFirstProfileSaveSync({ profileId, email, client, raiseUnsubscribeAlert: (a) => alerts.push(a) });
  return { profileId, client, alerts, run };
};

describe("runFirstProfileSaveSync (inline hook)", () => {
  afterEach(cleanup);

  it("creates the subscriber with isweb-member + new when none exists", async () => {
    const { profileId, client, run } = await arrange("fs-alice@example.com");
    await run();

    expect(client.effects).toHaveLength(1);
    expect(client.effects[0]).toMatchObject({
      kind: "create",
      input: { email_address: "fs-alice@example.com", tags: ["weekly", "isweb-member", "new"] },
    });
    expect(await subscriberIdOf(profileId)).not.toBeNull();
  });

  it("seeds metadata.name on create from the profile's display name", async () => {
    const { client, run } = await arrange("fs-name@example.com", { displayName: "Ada Lovelace" });
    await run();

    expect(client.effects[0]).toMatchObject({
      kind: "create",
      input: { email_address: "fs-name@example.com", metadata: { name: "Ada Lovelace" } },
    });
    expect((await client.getSubscriber("fs-name@example.com"))?.metadata).toEqual({ name: "Ada Lovelace" });
  });

  it("merges name into the full-overwrite PATCH, preserving other metadata", async () => {
    const { client, run } = await arrange("fs-merge@example.com", {
      displayName: "Grace Hopper",
      existing: { id: "sub_merge", type: "regular", tags: ["legacy-active"], metadata: { external_id: "crm-42" } },
    });
    await run();

    const after = await client.getSubscriber("sub_merge");
    expect(after?.tags).toEqual(["isweb-member", "returning", "weekly"]);
    // external_id survives the overwrite; name is added alongside it.
    expect(after?.metadata).toEqual({ external_id: "crm-42", name: "Grace Hopper" });
  });

  it("writes no metadata.name when the display name is blank", async () => {
    const { client, run } = await arrange("fs-blank@example.com", { displayName: "   " });
    await run();

    const created = client.effects[0];
    expect(created.kind).toBe("create");
    // Never seed an empty/whitespace name onto a fresh subscriber.
    if (created.kind === "create") expect(created.input.metadata).toBeUndefined();
  });

  it("does a full-overwrite PATCH with isweb-member + returning when subscriber exists and lacks isweb-member", async () => {
    const { profileId, client, run } = await arrange("fs-bob@example.com", {
      existing: { id: "sub_bob", type: "regular", tags: ["legacy-active", "human-vip"] },
    });
    await run();

    // Full overwrite — legacy-active and human-vip both gone, as the design
    // intends for the discrete signup moment. Real Buttondown (and the fake)
    // return tags sorted ascending.
    expect((await client.getSubscriber("sub_bob"))?.tags).toEqual(["isweb-member", "returning", "weekly"]);
    expect(await subscriberIdOf(profileId)).toBe("sub_bob");
  });

  it("no-ops when the subscriber already has isweb-member (don't clobber human tags)", async () => {
    const { profileId, client, run } = await arrange("fs-carol@example.com", {
      existing: { id: "sub_carol", type: "regular", tags: ["weekly", "human-vip", "isweb-member"] },
    });
    await run();

    expect((await client.getSubscriber("sub_carol"))?.tags.sort()).toEqual(["human-vip", "isweb-member", "weekly"]);
    expect(client.effects).toHaveLength(0);
    // Subscriber id still recorded.
    expect(await subscriberIdOf(profileId)).toBe("sub_carol");
  });

  it("raises an unsubscribe alert and writes nothing when the subscriber is unsubscribed", async () => {
    // Unique slug per run: parallel files share one DB, so a fixed slug
    // races buttondown-sync's twin test on programs_slug_unique.
    const heldSlug = `weekly-prog-${randomUUID().slice(0, 8)}`;
    const { profileId, client, alerts, run } = await arrange("fs-dan@example.com", {
      slug: heldSlug,
      existing: { id: "sub_dan", type: "unsubscribed", tags: ["weekly"] },
    });
    await run();

    expect(client.effects).toHaveLength(0);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ profileId, email: "fs-dan@example.com", programSlugsHeld: [heldSlug] });
  });

  it("raises no alert for an unsubscribed subscriber when the member holds no tagged program", async () => {
    const { profileId, alerts, run } = await arrange("fs-dan-left@example.com", {
      enrolled: false,
      existing: { id: "sub_dan_left", type: "unsubscribed", tags: ["weekly", "isweb-member"] },
    });
    await run();

    // Recorded just before the unsubscribed branch: proves the run got there.
    expect(await subscriberIdOf(profileId)).toBe("sub_dan_left");
    expect(alerts).toHaveLength(0);
  });

  it("dry-run records the create effect without persisting subscriber id on the profile", async () => {
    const { profileId, client, run } = await arrange("fs-eve@example.com", { write: false });
    await run();

    expect(client.effects[0]).toMatchObject({ kind: "create", dryRun: true });
    expect(await subscriberIdOf(profileId)).toBeNull();
  });

  it("skips the create entirely for a hidden profile with no existing subscriber", async () => {
    const { profileId, client, run } = await arrange("fs-frank@example.com", { hidden: true });
    await run();

    expect(client.effects).toHaveLength(0);
    expect(await subscriberIdOf(profileId)).toBeNull();
  });

  it("still PATCHes tags for a hidden profile whose subscriber already exists", async () => {
    const { client, run } = await arrange("fs-gina@example.com", {
      hidden: true,
      existing: { id: "sub_gina", type: "regular", tags: ["legacy-active"] },
    });
    await run();

    expect((await client.getSubscriber("sub_gina"))?.tags).toEqual(["isweb-member", "returning", "weekly"]);
  });

  // Defense in depth against an E2E or fixture user reaching this
  // hook in a prod-keyed environment. The hook must not call into the
  // client for a reserved-TLD email — no mutations, no recorded id.
  it("skips entirely when the email ends in a reserved TLD", async () => {
    const { profileId, client, run } = await arrange("fs-test@testfake.local");
    await run();

    expect(client.effects).toHaveLength(0);
    expect(client.subscribers.size).toBe(0);
    expect(await subscriberIdOf(profileId)).toBeNull();
  });
});
