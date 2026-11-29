// The probe sequence (docs/design-buttondown.md, Appendix A), shared by the
// recorder and the replayer. Not a `.test.ts`, so vitest doesn't collect it.

import { ButtondownApiError, type ButtondownClient, type ButtondownSubscriber } from "@/server/buttondown";

// assertTestNewsletter refuses any key whose newsletter isn't this one.
export const EXPECTED_TEST_NEWSLETTER_USERNAME = "intentional-society-api-tests";

export const assertTestNewsletter = async (client: ButtondownClient): Promise<void> => {
  const account = await client.getAccount();
  if (account.username !== EXPECTED_TEST_NEWSLETTER_USERNAME) {
    throw new Error(
      `assertTestNewsletter: refusing to proceed. Key resolves to newsletter "${account.username}", expected "${EXPECTED_TEST_NEWSLETTER_USERNAME}". Check BUTTONDOWN_TEST_API_KEY in .env.prod.`,
    );
  }
};

// Cross-probe state. Probe 01 (list-seeded) populates `seededByEmail`
// so later probes can look up ids without knowing them ahead of time.
// Probe 06 (create-fresh) stashes its result so the patch and delete
// probes (08-10, 12) can target it.
export type ProbeContext = {
  seededByEmail: Map<string, ButtondownSubscriber>;
  createdSubscriber: ButtondownSubscriber | null;
};

export type Probe = {
  name: string;
  run: (client: ButtondownClient, ctx: ProbeContext) => Promise<unknown>;
};

export type ProbeResult = {
  name: string;
  result: unknown;
};

// dave (untagged) and frank (super-tagged) are the unsubscribed pair; henry is
// the unsubscribe-then-resubscribe target.
export const SEED_EMAILS = {
  alice: "alice.01@fixture.test",
  bob: "bob.02@fixture.test",
  carol: "carol.03@fixture.test",
  dave: "dave.04@fixture.test",
  frank: "frank.06@fixture.test",
  henry: "henry.08@fixture.test",
} as const;

export const PROBE_CREATED_EMAIL = "probe-created@fixture.test";
export const PROBE_CREATED_EMAIL_RENAMED = "probe-created-renamed@fixture.test";
export const PROBE_CREATED_EMAIL_FINAL = "probe-created-final@fixture.test";
export const PROBE_METADATA_EMAIL = "probe-metadata@fixture.test";
export const PROBE_MISSING_ID = "missing-subscriber-for-probe-04";
export const PROBE_MISSING_EMAIL = "nobody-here@fixture.test";

export const buildProbes = (): Probe[] => [
  {
    name: "01-list-seeded",
    run: async (client, ctx) => {
      const list = await client.listSubscribers();
      for (const sub of list) {
        ctx.seededByEmail.set(sub.email_address.toLowerCase(), sub);
      }
      return list;
    },
  },
  {
    name: "02-get-account",
    run: async (client) => client.getAccount(),
  },
  {
    name: "03-get-by-id",
    run: async (client, ctx) => {
      const alice = ctx.seededByEmail.get(SEED_EMAILS.alice);
      if (!alice) throw new Error("probe 03: alice missing from seed");
      return client.getSubscriber(alice.id);
    },
  },
  {
    name: "04-get-by-email",
    run: async (client) => client.getSubscriber(SEED_EMAILS.alice),
  },
  {
    name: "05-get-missing-id",
    run: async (client) => client.getSubscriber(PROBE_MISSING_ID),
  },
  {
    name: "06-get-missing-email",
    run: async (client) => client.getSubscriber(PROBE_MISSING_EMAIL),
  },
  {
    name: "07-get-unsubscribed-member",
    run: async (client) => client.getSubscriber(SEED_EMAILS.frank),
  },
  {
    name: "08-get-unsubscribed-nonmember",
    run: async (client) => client.getSubscriber(SEED_EMAILS.dave),
  },
  {
    name: "09-create-fresh",
    run: async (client, ctx) => {
      const result = await client.createSubscriber({
        email_address: PROBE_CREATED_EMAIL,
        tags: ["probe-fresh"],
        type: "regular",
      });
      if (!("dryRun" in result)) ctx.createdSubscriber = result;
      return result;
    },
  },
  {
    name: "10-create-duplicate",
    run: async (client) =>
      client.createSubscriber({
        email_address: PROBE_CREATED_EMAIL,
        tags: ["probe-dup-attempt"],
        type: "regular",
      }),
  },
  {
    name: "11-patch-tags",
    run: async (client, ctx) => {
      if (!ctx.createdSubscriber) throw new Error("probe 11: createdSubscriber missing");
      return client.updateSubscriber(ctx.createdSubscriber.id, {
        tags: ["probe-patched-tags"],
      });
    },
  },
  {
    name: "12-patch-email",
    run: async (client, ctx) => {
      if (!ctx.createdSubscriber) throw new Error("probe 12: createdSubscriber missing");
      return client.updateSubscriber(ctx.createdSubscriber.id, {
        email_address: PROBE_CREATED_EMAIL_RENAMED,
      });
    },
  },
  {
    // Documents a wire-layer surprise: PATCH email_address to the
    // subscriber's CURRENT value returns 400 "email_already_exists".
    // Buttondown's email PATCH is not idempotent.
    name: "13-patch-both-same-email",
    run: async (client, ctx) => {
      if (!ctx.createdSubscriber) throw new Error("probe 13: createdSubscriber missing");
      return client.updateSubscriber(ctx.createdSubscriber.id, {
        tags: ["probe-patched-tags", "probe-extra"],
        email_address: PROBE_CREATED_EMAIL_RENAMED,
      });
    },
  },
  {
    // Happy-path patch-both: sends a NEW email value so Buttondown
    // accepts the change. Pairs with 13 — together they cover both
    // the success and the same-value-rejection cases.
    name: "14-patch-both-new-email",
    run: async (client, ctx) => {
      if (!ctx.createdSubscriber) throw new Error("probe 14: createdSubscriber missing");
      return client.updateSubscriber(ctx.createdSubscriber.id, {
        tags: ["probe-patched-tags", "probe-extra"],
        email_address: PROBE_CREATED_EMAIL_FINAL,
      });
    },
  },
  {
    name: "15-patch-existing-unsubscribe",
    run: async (client, ctx) => {
      const henry = ctx.seededByEmail.get(SEED_EMAILS.henry);
      if (!henry) throw new Error("probe 15: henry missing from seed");
      return client.updateSubscriber(henry.id, { type: "unsubscribed" });
    },
  },
  {
    name: "16-patch-existing-resubscribe",
    run: async (client, ctx) => {
      const henry = ctx.seededByEmail.get(SEED_EMAILS.henry);
      if (!henry) throw new Error("probe 16: henry missing from seed");
      return client.updateSubscriber(henry.id, { type: "regular" });
    },
  },
  {
    name: "17-list-after-mutations",
    run: async (client) => client.listSubscribers(),
  },
  {
    name: "18-delete-probe-created",
    run: async (client, ctx) => {
      if (!ctx.createdSubscriber) throw new Error("probe 18: createdSubscriber missing");
      return client.deleteSubscriber(ctx.createdSubscriber.id);
    },
  },
  {
    name: "19-delete-missing",
    run: async (client) => client.deleteSubscriber(PROBE_MISSING_ID),
  },
  {
    // Merge or replace (#444): PATCH only `name` onto a subscriber with a
    // second metadata key, and record whether it survives, for the fake to
    // reproduce. Creates and deletes its own subscriber, staying idempotent.
    name: "20-patch-metadata-partial",
    run: async (client) => {
      const created = await client.createSubscriber({
        email_address: PROBE_METADATA_EMAIL,
        tags: ["probe-metadata"],
        type: "regular",
        metadata: { name: "Probe Original", external_id: "ext-444" },
      });
      if ("dryRun" in created) throw new Error("probe 20: unexpected dry-run");
      await client.updateSubscriber(created.id, { metadata: { name: "Probe Renamed" } });
      const after = await client.getSubscriber(created.id);
      await client.deleteSubscriber(created.id);
      return after;
    },
  },
];

// Shared by record and replay so both handle errors alike. A ButtondownApiError
// is captured as a value; anything else aborts. err.message is left out: the
// client builds it, and its parts are already in http_calls.
export const runProbeSequence = async (client: ButtondownClient): Promise<ProbeResult[]> => {
  const ctx: ProbeContext = { seededByEmail: new Map(), createdSubscriber: null };
  const results: ProbeResult[] = [];
  for (const probe of buildProbes()) {
    try {
      const raw = await probe.run(client, ctx);
      results.push({ name: probe.name, result: raw === undefined ? { __void: true } : raw });
    } catch (err) {
      if (err instanceof ButtondownApiError) {
        results.push({
          name: probe.name,
          result: { __error: { name: err.name, status: err.status } },
        });
      } else {
        throw err;
      }
    }
  }
  return results;
};
