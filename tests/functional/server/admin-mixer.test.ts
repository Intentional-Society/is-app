import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import app from "@/server/api";
import { db } from "@/server/db";
import { mixerGroups, mixerPairings, mixerRounds, profilePrograms } from "@/server/schema";

import { authAs, cleanup, createProgram, createUser, jsonInit } from "./helpers";

type Person = { id: string; profileId: string | null; name: string };
type Round = {
  round: { id: string; name: string; committedAt: string | null; defaultGroupSize: number };
  participants: Person[];
  groups: { id: string; position: number; notes: string | null; memberIds: string[] }[];
  pairings: { id: string; groupId: string; personAId: string; personBId: string; met: boolean; notes: string | null }[];
};

const call = async <T = Record<string, unknown>>(method: string, path: string, body?: unknown) => {
  const res = await app.request(`/api/admin/mixer${path}`, body === undefined ? { method } : jsonInit(method, body));
  return { status: res.status, body: (await res.json()) as T };
};

describe("Admin mixer API", () => {
  let admin: string;
  let programId: string;
  let members: string[];
  // Unique per test, so name matching never meets another file's fixtures.
  let tag: string;
  const nameOf = (i: number) => `Mixer ${tag} Person${i}`;

  const makeMixer = async (defaultGroupSize = 2) => {
    const id = await createProgram({ name: `Mixer ${tag}` });
    expect((await call("PUT", `/programs/${id}`, { defaultGroupSize })).status).toBe(200);
    return id;
  };
  const newRound = async (period = "Q4") => {
    const res = await call<{ id: string }>("POST", "/rounds", { programId, period, year: 2026 });
    expect(res.status).toBe(201);
    return res.body.id;
  };
  const getRound = async (id: string) => (await call<Round>("GET", `/rounds/${id}`)).body;
  // A round with these members as participants; returns their person ids in order.
  const roundWith = async (profileIds: string[], period = "Q4") => {
    const id = await newRound(period);
    const res = await call<{ participants: Person[] }>("PUT", `/rounds/${id}/participants`, { profileIds });
    expect(res.status).toBe(200);
    const people = profileIds.map((pid) => res.body.participants.find((p) => p.profileId === pid)?.id as string);
    return { id, people };
  };
  const commit = async (id: string, groups: string[][]) => {
    expect((await call("PUT", `/rounds/${id}/groups`, { groups })).status).toBe(200);
    expect((await call("POST", `/rounds/${id}/commit`)).status).toBe(200);
  };

  beforeEach(async () => {
    tag = randomUUID().slice(0, 8);
    admin = await createUser({ isAdmin: true });
    members = [];
    for (let i = 0; i < 5; i++) members.push(await createUser({ displayName: nameOf(i) }));
    authAs(admin);
    programId = await makeMixer();
  });

  afterEach(cleanup);

  it("is a 404 for a non-admin", async () => {
    authAs(members[0]);
    expect((await call("GET", "/programs")).status).toBe(404);
    expect((await call("POST", "/rounds", { programId, period: "Q1", year: 2026 })).status).toBe(404);
  });

  describe("programs and rounds", () => {
    it("lists mixer programs with their settings and rounds", async () => {
      const roundId = await newRound();
      const { body } = await call<{
        programs: { id: string; defaultGroupSize: number; rounds: { id: string; name: string }[] }[];
      }>("GET", "/programs");
      const program = body.programs.find((p) => p.id === programId);
      expect(program).toMatchObject({ defaultGroupSize: 2 });
      expect(program?.rounds).toEqual([expect.objectContaining({ id: roundId, name: `Mixer ${tag} · Q4 2026` })]);
    });

    it("validates settings and answers 404 for an unknown program", async () => {
      expect((await call("PUT", `/programs/${programId}`, { defaultGroupSize: 1 })).status).toBe(400);
      expect((await call("PUT", `/programs/${programId}`, { defaultGroupSize: 2, cadence: "weekly" })).status).toBe(
        400,
      );
      expect((await call("PUT", `/programs/${programId}`, { defaultGroupSize: 2, cadence: "monthly" })).status).toBe(
        200,
      );
      expect((await call("PUT", `/programs/${randomUUID()}`, { defaultGroupSize: 4 })).status).toBe(404);
    });

    it("allows one round per program per period", async () => {
      await newRound("Q3");
      const again = await call("POST", "/rounds", { programId, period: "Q3", year: 2026 });
      expect(again).toEqual({ status: 409, body: { error: "round_exists" } });
      expect((await call("POST", "/rounds", { programId, period: "Q3", year: 2027 })).status).toBe(201);
    });

    it("refuses a round for a program that is not a mixer, and a bad body", async () => {
      const plain = await createProgram();
      expect((await call("POST", "/rounds", { programId: plain, period: "Q1", year: 2026 })).status).toBe(404);
      expect((await call("POST", "/rounds", { programId, period: " ", year: 2026 })).status).toBe(400);
      expect((await call("POST", "/rounds", { programId, period: "Q1", year: 26 })).status).toBe(400);
    });

    it("deletes a draft but not a committed round", async () => {
      const draft = await newRound("Q1");
      expect((await call("DELETE", `/rounds/${draft}`)).status).toBe(200);
      expect((await call("GET", `/rounds/${draft}`)).status).toBe(404);

      const { id, people } = await roundWith(members.slice(0, 2), "Q2");
      await commit(id, [people]);
      expect(await call("DELETE", `/rounds/${id}`)).toEqual({ status: 409, body: { error: "not_draft" } });
    });
  });

  describe("participants", () => {
    it("sets participants by id and by pasted name, reporting names it can't place", async () => {
      await createUser({ displayName: `Mixer ${tag} Twin` });
      await createUser({ displayName: `Mixer ${tag} Twin` });
      const id = await newRound();
      const { status, body } = await call<{ participants: Person[]; unmatched: string[]; ambiguous: string[] }>(
        "PUT",
        `/rounds/${id}/participants`,
        { profileIds: [members[0]], names: [`  mixer ${tag}  PERSON1 `, "Nobody Here", `Mixer ${tag} Twin`, ""] },
      );
      expect(status).toBe(200);
      expect(body.participants.map((p) => p.name)).toEqual([nameOf(0), nameOf(1)]);
      expect(body.unmatched).toEqual(["Nobody Here"]);
      expect(body.ambiguous).toEqual([`Mixer ${tag} Twin`]);
    });

    it("replaces the set, and takes a dropped person out of the draft groups", async () => {
      const { id, people } = await roundWith(members.slice(0, 3));
      await call("PUT", `/rounds/${id}/groups`, { groups: [[people[0], people[1]], [people[2]]] });

      await call("PUT", `/rounds/${id}/participants`, { profileIds: members.slice(0, 2) });
      const round = await getRound(id);
      expect(round.participants.map((p) => p.id).sort()).toEqual([people[0], people[1]].sort());
      expect(round.groups.map((g) => g.memberIds.length)).toEqual([2, 0]);
    });

    it("rejects an unknown member and a committed round", async () => {
      const { id, people } = await roundWith(members.slice(0, 2));
      const unknown = await call("PUT", `/rounds/${id}/participants`, { profileIds: [randomUUID()] });
      expect(unknown).toEqual({ status: 400, body: { error: "unknown_profile" } });

      await commit(id, [people]);
      const late = await call("PUT", `/rounds/${id}/participants`, { profileIds: members });
      expect(late).toEqual({ status: 409, body: { error: "not_draft" } });
    });
  });

  describe("groups", () => {
    it("suggests groups for every participant without saving them", async () => {
      const { id, people } = await roundWith(members);
      const { status, body } = await call<{ groups: string[][]; checks: { repeats: unknown[] }[] }>(
        "POST",
        `/rounds/${id}/suggest`,
      );
      expect(status).toBe(200);
      expect(body.groups.map((g) => g.length).sort()).toEqual([2, 3]);
      expect(body.groups.flat().sort()).toEqual([...people].sort());
      expect(body.checks).toEqual([{ repeats: [] }, { repeats: [] }]);
      expect((await getRound(id)).groups).toEqual([]);
    });

    it("uses the program's group size", async () => {
      programId = await makeMixer(4);
      const { id } = await roundWith(members);
      const { body } = await call<{ groups: string[][] }>("POST", `/rounds/${id}/suggest`);
      expect(body.groups.map((g) => g.length)).toEqual([3, 2]);
    });

    it("saves the draft groups in order, replacing the previous ones", async () => {
      const { id, people } = await roundWith(members.slice(0, 4));
      await call("PUT", `/rounds/${id}/groups`, { groups: [people] });
      const groups = [
        [people[2], people[0]],
        [people[1], people[3]],
      ];
      expect((await call("PUT", `/rounds/${id}/groups`, { groups })).status).toBe(200);
      const saved = (await getRound(id)).groups;
      expect(saved.map((g) => [...g.memberIds].sort())).toEqual(groups.map((g) => [...g].sort()));
      expect(saved.map((g) => g.position)).toEqual([0, 1]);
    });

    it("rejects someone who is not a participant, or is in two groups", async () => {
      const { id, people } = await roundWith(members.slice(0, 2));
      const other = await roundWith([members[2]], "Q1");
      const outsider = await call("PUT", `/rounds/${id}/groups`, { groups: [[people[0], other.people[0]]] });
      expect(outsider).toEqual({ status: 400, body: { error: "not_participant" } });
      const twice = await call("PUT", `/rounds/${id}/groups`, { groups: [[people[0], people[1]], [people[0]]] });
      expect(twice).toEqual({ status: 400, body: { error: "duplicate_person" } });
      expect((await call("PUT", `/rounds/${id}/groups`, { groups: [[]] })).status).toBe(400);
    });
  });

  describe("commit", () => {
    it("writes one met pairing per pair in each group", async () => {
      const { id, people } = await roundWith(members);
      await commit(id, [people.slice(0, 3), people.slice(3)]);

      const round = await getRound(id);
      expect(round.round.committedAt).not.toBeNull();
      expect(round.pairings).toHaveLength(4); // 3 in the trio, 1 in the pair
      expect(round.pairings.every((p) => p.met && p.notes === null && p.personAId < p.personBId)).toBe(true);
      const trio = round.groups[0];
      expect(round.pairings.filter((p) => p.groupId === trio.id)).toHaveLength(3);
    });

    it("refuses a round with no groups, a group of one, or one already committed", async () => {
      const { id, people } = await roundWith(members.slice(0, 3));
      expect(await call("POST", `/rounds/${id}/commit`)).toEqual({ status: 409, body: { error: "no_groups" } });

      await call("PUT", `/rounds/${id}/groups`, { groups: [[people[0], people[1]], [people[2]]] });
      expect(await call("POST", `/rounds/${id}/commit`)).toEqual({ status: 409, body: { error: "group_too_small" } });
      expect((await getRound(id)).pairings).toEqual([]);

      await commit(id, [people]);
      expect(await call("POST", `/rounds/${id}/commit`)).toEqual({ status: 409, body: { error: "not_draft" } });
      expect(await call("PUT", `/rounds/${id}/groups`, { groups: [people] })).toEqual({
        status: 409,
        body: { error: "not_draft" },
      });
      expect((await db.select().from(mixerPairings).where(eq(mixerPairings.roundId, id))).length).toBe(3);
    });
  });

  describe("after a round", () => {
    let roundId: string;
    let people: string[];

    beforeEach(async () => {
      ({ id: roundId, people } = await roundWith(members.slice(0, 2), "Q1"));
      await commit(roundId, [people]);
    });

    const check = async (groups: string[][]) =>
      (
        await call<{ checks: { repeats: { a: string; b: string; rounds: string[] }[] }[] }>(
          "POST",
          `/rounds/${roundId}/check`,
          { groups },
        )
      ).body.checks;

    it("reports a repeat and where the two met, across programs", async () => {
      programId = await makeMixer();
      const next = await roundWith(members.slice(0, 3), "Q2");
      expect(next.people.slice(0, 2)).toEqual(people); // one person row per member

      const checks = await check([people, [people[0], next.people[2]]]);
      expect(checks[0].repeats).toEqual([
        { a: expect.any(String), b: expect.any(String), rounds: [`Mixer ${tag} · Q1 2026`] },
      ]);
      expect(checks[1].repeats).toEqual([]);
    });

    it("stops counting a pair marked not met, so they can be matched again", async () => {
      const [pairing] = (await getRound(roundId)).pairings;
      const res = await call("PATCH", `/pairings/${pairing.id}`, { met: false, notes: "  no-show " });
      expect(res.status).toBe(200);
      expect((await getRound(roundId)).pairings[0]).toMatchObject({ met: false, notes: "no-show" });

      expect((await check([people]))[0].repeats).toEqual([]);
      const pair = await call("GET", `/pairs/${people[0]}/${people[1]}`);
      expect(pair.body).toEqual({ count: 0, rounds: [] });
    });

    it("validates pairing and group updates", async () => {
      const round = await getRound(roundId);
      expect((await call("PATCH", `/pairings/${round.pairings[0].id}`, {})).status).toBe(400);
      expect((await call("PATCH", `/pairings/${round.pairings[0].id}`, { met: "no" })).status).toBe(400);
      expect((await call("PATCH", `/pairings/${randomUUID()}`, { met: false })).status).toBe(404);
      expect((await call("PATCH", `/groups/${randomUUID()}`, { notes: "x" })).status).toBe(404);
    });

    it("keeps a group note on the group, not on its pairings", async () => {
      const round = await getRound(roundId);
      expect((await call("PATCH", `/groups/${round.groups[0].id}`, { notes: "Bill reassigned" })).status).toBe(200);
      const after = await getRound(roundId);
      expect(after.groups[0].notes).toBe("Bill reassigned");
      expect(after.pairings[0].notes).toBeNull();
    });

    it("gives a person's history and a pair's history", async () => {
      const history = await call<{
        person: Person;
        timesMet: number;
        pairings: { round: string; met: boolean; partner: Person }[];
      }>("GET", `/people/${people[0]}/history`);
      expect(history.body.person.name).toBe(nameOf(0));
      expect(history.body.timesMet).toBe(1);
      expect(history.body.pairings).toEqual([
        expect.objectContaining({
          round: `Mixer ${tag} · Q1 2026`,
          met: true,
          partner: expect.objectContaining({ name: nameOf(1) }),
        }),
      ]);

      const pair = await call("GET", `/pairs/${people[1]}/${people[0]}`);
      expect(pair.body).toEqual({ count: 1, rounds: [`Mixer ${tag} · Q1 2026`] });

      const everyone = await call<{ people: Person[] }>("GET", "/people");
      expect(everyone.body.people.filter((p) => people.includes(p.id)).map((p) => p.name)).toEqual([
        nameOf(0),
        nameOf(1),
      ]);
      expect((await call("GET", "/pairs/x/y")).status).toBe(400);
      expect((await call("GET", `/people/${randomUUID()}/history`)).status).toBe(404);
    });

    it("lists the program's active participants with their fairness flags", async () => {
      await db.insert(profilePrograms).values([
        { profileId: members[0], programId },
        { profileId: members[1], programId },
        { profileId: members[2], programId },
        { profileId: members[3], programId, leftAt: new Date() },
      ]);
      const { status, body } = await call<{
        roster: {
          profileId: string;
          personId: string | null;
          timesMet: number;
          lastRound: string | null;
          flag: string | null;
        }[];
      }>("GET", `/programs/${programId}/fairness`);
      expect(status).toBe(200);
      // Mean of 1, 1, 0 is 2/3: the never-matched member first.
      expect(body.roster).toEqual([
        expect.objectContaining({ profileId: members[2], personId: null, timesMet: 0, lastRound: null, flag: "never" }),
        expect.objectContaining({
          profileId: members[0],
          timesMet: 1,
          lastRound: `Mixer ${tag} · Q1 2026`,
          flag: null,
        }),
        expect.objectContaining({ profileId: members[1], timesMet: 1, flag: null }),
      ]);
      expect((await call("GET", `/programs/${randomUUID()}/fairness`)).status).toBe(404);
    });
  });

  it("removes a round's groups and pairings with its program", async () => {
    const { id, people } = await roundWith(members.slice(0, 2));
    await commit(id, [people]);
    await cleanup();
    expect(await db.select().from(mixerRounds).where(eq(mixerRounds.id, id))).toEqual([]);
    expect(await db.select().from(mixerGroups).where(eq(mixerGroups.roundId, id))).toEqual([]);
  });
});
