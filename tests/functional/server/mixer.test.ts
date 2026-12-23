import { inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import {
  type Connection,
  currentPeriod,
  fairness,
  firstInPool,
  freshPartners,
  groupRepeats,
  oldestRepeat,
  pairHistory,
  roundName,
  suggestRound,
  timesMet,
} from "@/lib/mixer";
import { db } from "@/server/db";
import { listConnections } from "@/server/mixer";
import { mixerGroups, mixerPairings, mixerPeople, mixerRounds } from "@/server/schema";

import { cleanup, createProgram, createUser } from "./helpers";

const met = (a: string, b: string, round = "R1", at = 1): Connection => ({ a, b, round, at });
const people = (n: number) => Array.from({ length: n }, (_, i) => `p${String(i).padStart(2, "0")}`);

// A fixed sequence, so tie-breaks are repeatable.
const seeded = (seed = 1) => {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
};
// Leaves the pool in the order given: with every swap index equal to i,
// the shuffle moves nothing.
const noShuffle = () => 0.999999;

describe("derived numbers", () => {
  const history = [
    met("ann", "bo", "Pod · Q1 2026", 100),
    met("ann", "cy", "Pod · Q1 2026", 100),
    met("bo", "cy", "Pod · Q1 2026", 100),
    met("bo", "ann", "Gumball · Q2 2026", 200),
  ];

  it("names a round from its program, period and year", () => {
    expect(roundName("Gumball Machine", "Q4", 2026)).toBe("Gumball Machine · Q4 2026");
  });

  it("starts a new round on this month for a monthly program, else this quarter", () => {
    const december = new Date(2026, 11, 13);
    expect(currentPeriod("monthly", december)).toBe("Dec");
    expect(currentPeriod("quarterly", december)).toBe("Q4");
    expect(currentPeriod(null, new Date(2026, 3, 1))).toBe("Q2");
  });

  it("counts connections per person", () => {
    expect(Object.fromEntries(timesMet(history))).toEqual({ ann: 3, bo: 3, cy: 2 });
  });

  it("gives a pair's history most recent first, whichever way round they are asked", () => {
    expect(pairHistory(history, "ann", "bo")).toEqual({ count: 2, rounds: ["Gumball · Q2 2026", "Pod · Q1 2026"] });
    expect(pairHistory(history, "bo", "ann").count).toBe(2);
    expect(pairHistory(history, "ann", "dee")).toEqual({ count: 0, rounds: [] });
  });

  it("lists the participants a person has never met", () => {
    expect(freshPartners(history, "cy", ["ann", "bo", "cy", "dee", "eli", "dee"])).toEqual(["dee", "eli"]);
  });

  it("flags who was never matched and who is below the roster's average", () => {
    // Mean of 3, 3, 2, 0 is 2.
    expect(fairness([...history, met("ann", "x", "Old · Q1 2025", 50)], ["ann", "bo", "cy", "dee"])).toEqual([
      { person: "ann", timesMet: 4, lastRound: "Gumball · Q2 2026", flag: null },
      { person: "bo", timesMet: 3, lastRound: "Gumball · Q2 2026", flag: null },
      { person: "cy", timesMet: 2, lastRound: "Pod · Q1 2026", flag: "below_average" },
      { person: "dee", timesMet: 0, lastRound: null, flag: "never" },
    ]);
  });

  it("reports the pairs in a group who have already met", () => {
    expect(groupRepeats(["ann", "dee", "bo"], history)).toEqual([["ann", "bo"]]);
    expect(groupRepeats(["ann", "dee"], history)).toEqual([]);
  });
});

describe("suggestRound", () => {
  it("makes 11 pairs and a trio from 25 people", () => {
    const { groups } = suggestRound(people(25), 2, [], { random: seeded() });
    expect(groups.map((g) => g.length).sort()).toEqual([...Array(11).fill(2), 3]);
    expect(new Set(groups.flat()).size).toBe(25);
  });

  it("moves one person over so a group of four never leaves someone alone", () => {
    const { groups } = suggestRound(people(9), 4, [], { random: seeded() });
    expect(groups.map((g) => g.length)).toEqual([4, 3, 2]);
  });

  it("returns a lone participant as a group of one", () => {
    expect(suggestRound(["ann"], 2, []).groups).toEqual([["ann"]]);
  });

  it("ignores duplicate participants", () => {
    const { groups } = suggestRound(["ann", "bo", "ann", "bo"], 2, []);
    expect(groups).toHaveLength(1);
    expect([...groups[0]].sort()).toEqual(["ann", "bo"]);
  });

  it("places the people with the fewest connections first", () => {
    const history = [met("p00", "x"), met("p00", "y"), met("p01", "x")];
    const { groups } = suggestRound(people(4), 2, history, { random: seeded() });
    expect(groups.flat().slice(2)).toEqual(["p01", "p00"]);
  });

  it("never groups two people who have met while someone fresh is available", () => {
    // Twelve people in six pairs who have met. While a group of four is being
    // filled from five or more people, at most three are ruled out, so the
    // first two groups can always avoid a repeat.
    const twelve = people(12);
    const history = [0, 2, 4, 6, 8, 10].map((i) => met(twelve[i], twelve[i + 1]));
    for (let seed = 1; seed <= 50; seed++) {
      const { groups, repeats } = suggestRound(twelve, 4, history, { random: seeded(seed) });
      expect(groups.map((g) => g.length)).toEqual([4, 4, 4]);
      expect(repeats.slice(0, 2)).toEqual([[], []]);
    }
  });

  it("is unaffected by pairings that are not connections", () => {
    // The caller passes only met pairings, so a no-show pair is simply absent.
    const { groups, repeats } = suggestRound(["ann", "bo"], 2, []);
    expect(groups).toHaveLength(1);
    expect(repeats).toEqual([[]]);
  });

  it("reports an unavoidable repeat", () => {
    const { groups, repeats } = suggestRound(["ann", "bo"], 2, [met("ann", "bo")]);
    expect(groups).toHaveLength(1);
    expect(repeats[0]).toHaveLength(1);
  });

  it("varies with the random source and repeats with the same one", () => {
    const run = (seed: number) => suggestRound(people(10), 2, [], { random: seeded(seed) }).groups;
    expect(run(1)).toEqual(run(1));
    expect(run(1)).not.toEqual(run(2));
  });

  describe("when a repeat is unavoidable", () => {
    // ann has met everyone else: bo long ago, dee in between, cy recently.
    // The others' outside connections put ann first, then cy, bo, dee.
    const history = [
      met("ann", "bo", "Old", 10),
      met("ann", "dee", "Middle", 50),
      met("ann", "cy", "Recent", 90),
      ...["cy", "bo", "dee"].flatMap((p) => [met(p, `${p}-x`), met(p, `${p}-y`), met(p, `${p}-z`)]),
    ];
    const participants = ["ann", "cy", "bo", "dee"];

    it("pairs her with the person she met longest ago by default", () => {
      const { groups, repeats } = suggestRound(participants, 2, history, { random: noShuffle });
      expect(groups).toEqual([
        ["ann", "bo"],
        ["cy", "dee"],
      ]);
      expect(repeats).toEqual([[["ann", "bo"]], []]);
    });

    it("pairs her with whoever is next under the spreadsheet's rule", () => {
      const { groups } = suggestRound(participants, 2, history, { random: noShuffle, pickRepeat: firstInPool });
      expect(groups).toEqual([
        ["ann", "cy"],
        ["bo", "dee"],
      ]);
    });

    it("keeps pool order when the candidates last met the group at the same time", () => {
      expect(oldestRepeat(["ann"], ["cy", "bo"], () => 5)).toBe("cy");
    });
  });
});

describe("listConnections", () => {
  const guestIds: string[] = [];

  afterEach(async () => {
    await cleanup();
    if (guestIds.length > 0) await db.delete(mixerPeople).where(inArray(mixerPeople.id, guestIds.splice(0)));
  });

  it("returns met pairings with their round, and leaves out not-met ones", async () => {
    const programId = await createProgram({ name: "Test Mixer" });
    const profileId = await createUser({ displayName: "Mixer Member" });
    const inserted = await db
      .insert(mixerPeople)
      .values([{ profileId }, { name: "Record Only" }, { name: "No Show" }])
      .returning();
    guestIds.push(...inserted.filter((p) => p.profileId === null).map((p) => p.id));
    const [a, b, c] = inserted.map((p) => p.id).sort();

    const [round] = await db
      .insert(mixerRounds)
      .values({ programId, period: "Q4", year: 2026, committedAt: new Date("2026-10-01T00:00:00Z") })
      .returning();
    const [group] = await db.insert(mixerGroups).values({ roundId: round.id, position: 0 }).returning();
    await db.insert(mixerPairings).values([
      { roundId: round.id, groupId: group.id, personAId: a, personBId: b },
      { roundId: round.id, groupId: group.id, personAId: a, personBId: c, met: false },
    ]);

    const ours = (await listConnections()).filter((x) => [a, b, c].includes(x.a));
    expect(ours).toEqual([{ a, b, round: "Test Mixer · Q4 2026", at: Date.parse("2026-10-01T00:00:00Z") }]);
  });

  it("rejects a pairing stored the wrong way round", async () => {
    const programId = await createProgram();
    const inserted = await db
      .insert(mixerPeople)
      .values([{ name: "One" }, { name: "Two" }])
      .returning();
    guestIds.push(...inserted.map((p) => p.id));
    const [lo, hi] = inserted.map((p) => p.id).sort();
    const [round] = await db.insert(mixerRounds).values({ programId, period: "Q1", year: 2026 }).returning();
    const [group] = await db.insert(mixerGroups).values({ roundId: round.id, position: 0 }).returning();

    await expect(
      db.insert(mixerPairings).values({ roundId: round.id, groupId: group.id, personAId: hi, personBId: lo }),
    ).rejects.toThrow();
  });
});
