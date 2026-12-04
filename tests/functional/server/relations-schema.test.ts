import { eq, or } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { db } from "@/server/db";
import { createInvite } from "@/server/invites";
import { inviteHints, invites, relations } from "@/server/schema";

import { cleanup, createUser } from "./helpers";

const expectConstraintViolation = async (promise: Promise<unknown>, expected: string) => {
  try {
    await promise;
  } catch (err) {
    const cause = (err as { cause?: { constraint_name?: string } }).cause;
    expect(cause?.constraint_name).toBe(expected);
    return;
  }
  throw new Error(`expected ${expected} violation but query succeeded`);
};

// An invite from `createdBy`; returns its id.
const seedInvite = async (createdBy: string) => {
  const r = await createInvite({ createdBy, note: "constraint test invite" });
  if ("error" in r) throw new Error("seed failed");
  return (await db.select({ id: invites.id }).from(invites).where(eq(invites.code, r.code)))[0].id;
};

afterEach(cleanup);

describe("relations table constraints", () => {
  let relatorId: string;
  let relateeId: string;

  beforeEach(async () => {
    relatorId = await createUser();
    relateeId = await createUser();
  });

  it("accepts a confirmed relationship in each of 1..4", async () => {
    for (const value of [1, 2, 3, 4]) {
      const otherRelatee = await createUser();
      await db.insert(relations).values({ relatorId, relateeId: otherRelatee, value });
    }
    const rows = await db.select().from(relations).where(eq(relations.relatorId, relatorId));
    expect(rows.map((r) => r.value).sort()).toEqual([1, 2, 3, 4]);
    expect(rows.every((r) => !r.isHint)).toBe(true);
  });

  it("accepts a pending hint (value NULL, isHint true)", async () => {
    await db.insert(relations).values({ relatorId, relateeId, value: null, isHint: true, hintedBy: relateeId });
    const [row] = await db.select().from(relations).where(eq(relations.relatorId, relatorId));
    expect(row).toMatchObject({ value: null, isHint: true, hintedBy: relateeId });
  });

  it.each([
    ["relations_value_range", "value 0", { value: 0 }],
    ["relations_value_range", "value 5", { value: 5 }],
    ["relations_hint_state", "value set with isHint true", { value: 2, isHint: true }],
    ["relations_hint_state", "value NULL with isHint false", { value: null, isHint: false }],
  ])("%s rejects %s", async (constraint, _label, row) => {
    await expectConstraintViolation(db.insert(relations).values({ relatorId, relateeId, ...row }), constraint);
  });

  it("rejects relator == relatee (relations_no_self)", async () => {
    await expectConstraintViolation(
      db.insert(relations).values({ relatorId, relateeId: relatorId, value: 3 }),
      "relations_no_self",
    );
  });

  it("rejects duplicate (relator, relatee) pair (composite PK)", async () => {
    await db.insert(relations).values({ relatorId, relateeId, value: 3 });
    await expect(db.insert(relations).values({ relatorId, relateeId, value: 4 })).rejects.toThrow();
  });

  it("permits the reverse direction as a separate row", async () => {
    await db.insert(relations).values({ relatorId, relateeId, value: 3 });
    await db.insert(relations).values({ relatorId: relateeId, relateeId: relatorId, value: 2 });
    const rows = await db
      .select()
      .from(relations)
      .where(or(eq(relations.relatorId, relatorId), eq(relations.relatorId, relateeId)));
    expect(rows).toHaveLength(2);
  });
});

describe("invites.creator_value range", () => {
  let inviteId: string;
  const setValue = (relationValue: number) => db.update(invites).set({ relationValue }).where(eq(invites.id, inviteId));

  beforeEach(async () => {
    inviteId = await seedInvite(await createUser());
  });

  it("accepts NULL and each of 1, 2, 3, 4", async () => {
    const [row] = await db
      .select({ relationValue: invites.relationValue })
      .from(invites)
      .where(eq(invites.id, inviteId));
    expect(row.relationValue).toBeNull();
    for (const value of [1, 2, 3, 4]) await setValue(value);
  });

  it.each([0, 5])("rejects %i (invites_creator_value_range)", async (value) => {
    await expectConstraintViolation(setValue(value), "invites_creator_value_range");
  });
});

describe("invite_hints table constraints", () => {
  let creatorId: string;
  let relateeId: string;
  let inviteId: string;

  beforeEach(async () => {
    creatorId = await createUser();
    relateeId = await createUser();
    inviteId = await seedInvite(creatorId);
  });

  it("rejects duplicate (invite, relatee) pair (composite PK)", async () => {
    await db.insert(inviteHints).values({ inviteId, relateeId });
    await expect(db.insert(inviteHints).values({ inviteId, relateeId })).rejects.toThrow();
  });

  it("permits the same relatee across different invites", async () => {
    await db.insert(inviteHints).values({ inviteId, relateeId });
    await db.insert(inviteHints).values({ inviteId: await seedInvite(creatorId), relateeId });
  });

  it("cascades to invite_hints when the invite is deleted", async () => {
    await db.insert(inviteHints).values({ inviteId, relateeId });
    await db.delete(invites).where(eq(invites.id, inviteId));
    expect(await db.select().from(inviteHints).where(eq(inviteHints.inviteId, inviteId))).toHaveLength(0);
  });
});
