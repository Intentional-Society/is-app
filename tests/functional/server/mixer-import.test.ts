import { describe, expect, it } from "vitest";

import {
  createNameResolver,
  csvRecords,
  parseCsv,
  parseRoundName,
  periodDate,
  personKey,
  planImport,
} from "../../../scripts/lib/mixer-import";

const members = [
  { id: "a1", displayName: "Akhil Puri" },
  { id: "b1", displayName: "Bill Claff" },
  { id: "f1", displayName: "Faith Chiang" },
  { id: "k1", displayName: "C Kamion Davison" },
  { id: "j1", displayName: "Justin Navetski" },
  { id: "j2", displayName: "James Baker" },
  { id: "j3", displayName: "James Other" },
];
const resolver = () => createNameResolver(members, { JN: "Justin Navetski", James: "James Baker" }, ["Pooja"]);
const key = (r: ReturnType<typeof resolver>, name: string) => {
  const person = r.resolve(name);
  if (!person) throw new Error(`unresolved: ${name}`);
  return personKey(person);
};

describe("parseCsv", () => {
  it("reads quoted fields holding commas, quotes and newlines", () => {
    expect(parseCsv('a,"b, c","say ""hi""\nthere"\r\n1,2,3\n\n')).toEqual([
      ["a", "b, c", 'say "hi"\nthere'],
      ["1", "2", "3"],
    ]);
  });

  it("keys records by lower-cased header, skipping lines above it", () => {
    expect(csvRecords("About this tab,,\nRound,Person A,Met?\nx, Ann ,Yes", "round")).toEqual([
      { round: "x", "person a": "Ann", "met?": "Yes" },
    ]);
  });

  it("throws when the header row is missing", () => {
    expect(() => csvRecords("a,b\n1,2", "round")).toThrow('No header row starting with "round"');
  });
});

describe("parseRoundName", () => {
  it.each([
    ["Gumball Machine · Q4 2026", { programme: "Gumball Machine", period: "Q4", year: 2026 }],
    ["Presence Pod · 17 May 2026", { programme: "Presence Pod", period: "17 May", year: 2026 }],
    ["Casework Pod · July 2026", { programme: "Casework Pod", period: "July", year: 2026 }],
  ])("splits %s", (name, expected) => {
    expect(parseRoundName(name)).toEqual(expected);
  });

  it.each(["Gumball Machine", "Gumball Machine · Q4", "A · B · Q4 2026", "Gumball Machine · 2026"])(
    "rejects %s",
    (name) => {
      expect(parseRoundName(name)).toBeNull();
    },
  );
});

describe("periodDate", () => {
  it.each([
    ["Q4", "2026-10-01"],
    ["17 May", "2026-05-17"],
    ["July", "2026-07-01"],
  ])("dates %s", (period, expected) => {
    expect(periodDate(period, 2026)?.toISOString().slice(0, 10)).toBe(expected);
  });

  it("returns null for an unreadable period", () => {
    expect(periodDate("Spring", 2026)).toBeNull();
  });
});

describe("createNameResolver", () => {
  it("matches full names, aliases, unique first names and guests, ignoring case", () => {
    const r = resolver();
    expect(r.resolve("akhil puri")).toMatchObject({ kind: "member", id: "a1" });
    expect(r.resolve("JN")).toMatchObject({ kind: "member", id: "j1" });
    expect(r.resolve("Faith")).toMatchObject({ kind: "member", id: "f1" });
    expect(r.resolve("James")).toMatchObject({ kind: "member", id: "j2" }); // the alias beats the shared first name
    expect(r.resolve("pooja")).toEqual({ kind: "guest", name: "Pooja" });
    expect(r.unmatched.size).toBe(0);
  });

  it("reports unknown and ambiguous names", () => {
    const r = createNameResolver(members, {}, []);
    expect(r.resolve("Karla")).toBeNull();
    expect(r.resolve("James")).toBeNull();
    expect([...r.unmatched]).toEqual([
      ["Karla", "unknown"],
      ["James", "ambiguous"],
    ]);
  });
});

describe("planImport", () => {
  const pairs = csvRecords(
    [
      "Round,Person A,Person B,Met?,Notes",
      "Presence Pod · 17 May 2026,Akhil Puri,Bill Claff,No,",
      "Presence Pod · 17 May 2026,Akhil Puri,Faith Chiang,Yes,",
      "Presence Pod · 17 May 2026,Bill Claff,Faith Chiang,Yes,",
      "Gumball Machine · 12 Jul 2026,Bill Claff,Akhil Puri,Yes,",
      "Gumball Machine · 12 Jul 2026,Faith Chiang,C Kamion Davison,No,no-show",
      "Gumball Machine · 12 Jul 2026,JN,Pooja,Yes,",
    ].join("\n"),
    "round",
  );
  const log = csvRecords(
    [
      "Programme,When,Format,Members,Notes",
      'Presence Pod,17 May 2026,Pod,"Akhil Puri, Bill Claff, Faith Chiang",Bill reassigned',
    ].join("\n"),
    "programme",
  );

  it("builds rounds, groups and pairings, with the group note stored once", () => {
    const r = resolver();
    const plan = planImport(pairs, log, r);
    expect(plan.problems).toEqual([]);
    expect(plan.rounds.map((round) => round.name)).toEqual([
      "Presence Pod · 17 May 2026",
      "Gumball Machine · 12 Jul 2026",
    ]);

    const [pod, gumball] = plan.rounds;
    expect(pod.groups).toHaveLength(1);
    expect(pod.groups[0].notes).toBe("Bill reassigned");
    expect(pod.groups[0].pairings).toHaveLength(3);
    expect(pod.groups[0].pairings.every((p) => p.notes === null)).toBe(true);

    // No Round Log rows for this round: one group per pair.
    expect(gumball.groups.map((g) => g.members.length)).toEqual([2, 2, 2]);
    expect(gumball.groups[1].pairings[0]).toMatchObject({ met: false, notes: "no-show" });
  });

  it("counts only met pairings, across programmes", () => {
    const r = resolver();
    const plan = planImport(pairs, log, r);
    expect(plan.timesMet.get(key(r, "Akhil Puri"))).toBe(2); // Faith in the pod, Bill in gumball
    expect(plan.timesMet.get(key(r, "Bill Claff"))).toBe(2);
    expect(plan.timesMet.get(key(r, "C Kamion Davison"))).toBeUndefined();
    expect(plan.timesMet.get(key(r, "Pooja"))).toBe(1);
  });

  it("keeps pairs that share a person as separate groups, and a full set of pairs as one group", () => {
    const plan = planImport(
      csvRecords(
        [
          "Round,Person A,Person B,Met?,Notes",
          "Gumball Machine · Q4 2026,Akhil Puri,Bill Claff,Yes,",
          "Gumball Machine · Q4 2026,Bill Claff,Faith Chiang,Yes,",
          "Casework Pod · Q4 2026,Akhil Puri,Bill Claff,Yes,",
          "Casework Pod · Q4 2026,Bill Claff,Faith Chiang,Yes,",
          "Casework Pod · Q4 2026,Akhil Puri,Faith Chiang,No,",
        ].join("\n"),
        "round",
      ),
      [],
      resolver(),
    );
    expect(plan.problems).toEqual([]);
    expect(plan.rounds.map((r) => r.groups.map((g) => g.members.length))).toEqual([[2, 2], [3]]);
  });

  it("drops a one-pair group's note when it only repeats the pair's note", () => {
    const plan = planImport(
      csvRecords(
        "Round,Person A,Person B,Met?,Notes\nGumball Machine · Q4 2026,Akhil Puri,Bill Claff,No,didn't meet",
        "round",
      ),
      csvRecords(
        "Programme,When,Format,Members,Notes\nGumball Machine,Q4 2026,Pair,Akhil Puri  +  Bill Claff,didn't meet",
        "programme",
      ),
      resolver(),
    );
    expect(plan.problems).toEqual([]);
    expect(plan.rounds[0].groups[0]).toMatchObject({ notes: null, pairings: [{ notes: "didn't meet" }] });
  });

  it("reports a pair outside every logged group, a short group and a bad round name", () => {
    const plan = planImport(
      csvRecords(
        [
          "Round,Person A,Person B,Met?,Notes",
          "Presence Pod · 17 May 2026,Akhil Puri,C Kamion Davison,Yes,",
          "Nonsense,Akhil Puri,Bill Claff,Yes,",
        ].join("\n"),
        "round",
      ),
      log,
      resolver(),
    );
    expect(plan.problems).toEqual([
      'Pair not in any Round Log group of "Presence Pod · 17 May 2026": Akhil Puri + C Kamion Davison',
      'Unreadable round name: "Nonsense"',
      'Group of 3 in "Presence Pod · 17 May 2026" has 0 pairings, expected 3',
    ]);
  });
});
