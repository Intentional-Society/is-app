// An in-memory ButtondownClient, kept in sync with src/server/buttondown.ts by
// hand. Tests seed `initialSubscribers`, then assert on `effects` (every
// mutation attempt, dry-run or not) and `subscribers` (the store, which only
// changes when write=true).

import {
  type ButtondownAccount,
  ButtondownApiError,
  type ButtondownClient,
  type ButtondownSubscriber,
  type CreateSubscriberInput,
  type DryRunOutcome,
  type UpdateSubscriberInput,
} from "@/server/buttondown";

// Matches the real api-tests key, so assertTestNewsletter passes in replay.
const DEFAULT_FAKE_ACCOUNT: ButtondownAccount = {
  username: "intentional-society-api-tests",
};

export type FakeButtondownConfig = {
  write: boolean;
  initialSubscribers?: ButtondownSubscriber[];
  // A mismatched username exercises assertTestNewsletter's failure path.
  account?: ButtondownAccount;
};

export type FakeButtondownEffect =
  | { kind: "create"; input: CreateSubscriberInput; dryRun: boolean }
  | { kind: "update"; id: string; patch: UpdateSubscriberInput; dryRun: boolean }
  | { kind: "delete"; id: string; dryRun: boolean };

export type FakeButtondownClient = ButtondownClient & {
  effects: FakeButtondownEffect[];
  subscribers: Map<string, ButtondownSubscriber>;
};

let fakeIdCounter = 0;
const nextFakeId = () => `fakesub_${++fakeIdCounter}`;

// Buttondown returns tags sorted, so code can't come to rely on insertion order.
const sortTags = (tags: string[]): string[] => [...tags].sort();

export const createFakeButtondownClient = (config: FakeButtondownConfig = { write: true }): FakeButtondownClient => {
  const subscribers = new Map<string, ButtondownSubscriber>();
  for (const s of config.initialSubscribers ?? []) {
    // Buttondown returns `{}` for no metadata, never absent (Appendix A golds).
    subscribers.set(s.id, { ...s, tags: sortTags(s.tags), metadata: { ...(s.metadata ?? {}) } });
  }
  const account: ButtondownAccount = { ...(config.account ?? DEFAULT_FAKE_ACCOUNT) };
  const effects: FakeButtondownEffect[] = [];

  const findByEmail = (email: string): ButtondownSubscriber | undefined => {
    const lower = email.toLowerCase();
    for (const s of subscribers.values()) {
      if (s.email_address.toLowerCase() === lower) return s;
    }
    return undefined;
  };

  return {
    effects,
    subscribers,

    async listSubscribers() {
      // Snapshot — callers shouldn't see in-flight mutations during a
      // single iteration, so we return a copy of the values.
      return Array.from(subscribers.values()).map((s) => ({
        ...s,
        tags: [...s.tags],
        metadata: { ...(s.metadata ?? {}) },
      }));
    },

    async getAccount() {
      return { ...account };
    },

    async getSubscriber(idOrEmail) {
      const byId = subscribers.get(idOrEmail);
      if (byId) return byId;
      return findByEmail(idOrEmail) ?? null;
    },

    async createSubscriber(input: CreateSubscriberInput): Promise<ButtondownSubscriber | DryRunOutcome<"create">> {
      effects.push({ kind: "create", input, dryRun: !config.write });
      if (!config.write) {
        return { dryRun: true, intent: "create", payload: input };
      }
      if (findByEmail(input.email_address)) {
        // 400 email_already_exists (probe 10). Replay compares only name and
        // status.
        throw new ButtondownApiError(400, "fake: duplicate email");
      }
      const sub: ButtondownSubscriber = {
        id: nextFakeId(),
        email_address: input.email_address,
        type: "regular",
        tags: sortTags(input.tags),
        // Absent input metadata materializes as `{}`, mirroring real
        // Buttondown's create response (Appendix A golds).
        metadata: { ...(input.metadata ?? {}) },
      };
      subscribers.set(sub.id, sub);
      return { ...sub, metadata: { ...sub.metadata } };
    },

    async updateSubscriber(
      id: string,
      patch: UpdateSubscriberInput,
    ): Promise<ButtondownSubscriber | DryRunOutcome<"update">> {
      effects.push({ kind: "update", id, patch, dryRun: !config.write });
      if (!config.write) {
        return { dryRun: true, intent: "update", payload: { id, patch } };
      }
      const sub = subscribers.get(id);
      if (!sub) throw new ButtondownApiError(404, "fake: subscriber not found");
      if (patch.email_address !== undefined && findByEmail(patch.email_address) !== undefined) {
        // Even PATCHing a row to its own current email is a 400 (probe 13).
        throw new ButtondownApiError(400, "fake: email already in use");
      }
      const updated: ButtondownSubscriber = {
        ...sub,
        ...(patch.email_address !== undefined ? { email_address: patch.email_address } : {}),
        ...(patch.tags !== undefined ? { tags: sortTags(patch.tags) } : {}),
        ...(patch.type !== undefined ? { type: patch.type } : {}),
        // Buttondown replaces the whole blob rather than merging (probe 20).
        ...(patch.metadata !== undefined ? { metadata: { ...patch.metadata } } : {}),
      };
      subscribers.set(id, updated);
      return { ...updated, metadata: { ...(updated.metadata ?? {}) } };
    },

    async deleteSubscriber(id: string): Promise<undefined | DryRunOutcome<"delete">> {
      effects.push({ kind: "delete", id, dryRun: !config.write });
      if (!config.write) {
        return { dryRun: true, intent: "delete", payload: { id } };
      }
      if (!subscribers.has(id)) {
        throw new ButtondownApiError(404, "fake: subscriber not found");
      }
      subscribers.delete(id);
    },
  };
};
