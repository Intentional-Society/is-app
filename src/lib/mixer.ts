// The mixer's rules as pure functions (docs/design-mixer.md): suggesting a
// round, and the numbers derived from the history. No database access; the
// server loads connections and passes them in.

// Two people who met (a pairing with met = true), and the round it was in.
// `at` is when the round happened, in ms, for ordering.
export type Connection = { a: string; b: string; round: string; at: number };

export const roundName = (programName: string, period: string, year: number): string =>
  `${programName} · ${period} ${year}`;

// How often a mixer program runs. It only picks the period a new round starts
// on: this month for a monthly program, otherwise this quarter.
export const MIXER_CADENCES = ["monthly", "quarterly"] as const;
export type MixerCadence = (typeof MIXER_CADENCES)[number];

export const MIXER_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const currentPeriod = (cadence: MixerCadence | null, now: Date): string =>
  cadence === "monthly" ? MIXER_MONTHS[now.getMonth()] : `Q${Math.floor(now.getMonth() / 3) + 1}`;

const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

// Per pair, the rounds they met in, most recent first.
const indexConnections = (connections: Connection[]): Map<string, Connection[]> => {
  const byPair = new Map<string, Connection[]>();
  for (const c of connections) {
    const key = pairKey(c.a, c.b);
    byPair.set(key, [...(byPair.get(key) ?? []), c]);
  }
  for (const list of byPair.values()) list.sort((x, y) => y.at - x.at);
  return byPair;
};

// Connections per person. A group of four adds three to each member.
export const timesMet = (connections: Connection[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const c of connections) {
    counts.set(c.a, (counts.get(c.a) ?? 0) + 1);
    counts.set(c.b, (counts.get(c.b) ?? 0) + 1);
  }
  return counts;
};

// How often two people met and in which rounds, most recent first.
export const pairHistory = (connections: Connection[], a: string, b: string): { count: number; rounds: string[] } => {
  const met = indexConnections(connections).get(pairKey(a, b)) ?? [];
  return { count: met.length, rounds: met.map((c) => c.round) };
};

// The participants this person has never met.
export const freshPartners = (connections: Connection[], person: string, participants: string[]): string[] => {
  const met = indexConnections(connections);
  return [...new Set(participants)].filter((p) => p !== person && !met.has(pairKey(person, p)));
};

export type FairnessRow = {
  person: string;
  timesMet: number;
  // The most recent round this person met someone in; null when never.
  lastRound: string | null;
  // "below_average" is fewer connections than the roster's mean.
  flag: "never" | "below_average" | null;
};

export const fairness = (connections: Connection[], roster: string[]): FairnessRow[] => {
  const people = [...new Set(roster)];
  const counts = timesMet(connections);
  const last = new Map<string, Connection>();
  for (const c of connections) {
    for (const p of [c.a, c.b]) {
      if ((last.get(p)?.at ?? -Infinity) < c.at) last.set(p, c);
    }
  }
  const mean = people.reduce((sum, p) => sum + (counts.get(p) ?? 0), 0) / (people.length || 1);
  return people.map((person) => {
    const n = counts.get(person) ?? 0;
    return {
      person,
      timesMet: n,
      lastRound: last.get(person)?.round ?? null,
      flag: n === 0 ? "never" : n < mean ? "below_average" : null,
    };
  });
};

// Chooses who joins a group when everyone left in the pool has already met
// someone in it. `lastMet` gives when two people last met, or undefined.
export type RepeatPicker = (
  group: string[],
  pool: string[],
  lastMet: (a: string, b: string) => number | undefined,
) => string;

// The spreadsheet's rule: whoever is next in the pool.
export const firstInPool: RepeatPicker = (_group, pool) => pool[0];

// The candidate whose most recent meeting with the group is the oldest; the
// earlier in the pool on a tie. Not in the spreadsheet.
export const oldestRepeat: RepeatPicker = (group, pool, lastMet) => {
  const latest = (candidate: string) => Math.max(...group.map((member) => lastMet(candidate, member) ?? -Infinity));
  return pool.reduce((best, candidate) => (latest(candidate) < latest(best) ? candidate : best));
};

export type Suggestion = {
  groups: string[][];
  // Per group, in the same order: the pairs in it who have already met.
  repeats: [string, string][][];
};

// The pairs in a group who have already met.
export const groupRepeats = (group: string[], connections: Connection[]): [string, string][] => {
  const met = indexConnections(connections);
  return group.flatMap((a, i) =>
    group.slice(i + 1).flatMap((b): [string, string][] => (met.has(pairKey(a, b)) ? [[a, b]] : [])),
  );
};

// Groups the participants so that, where possible, no two people in a group
// have met. People with the fewest connections are placed first; `random`
// breaks ties among equals, so each call can suggest a different round.
export const suggestRound = (
  participants: string[],
  groupSize: number,
  connections: Connection[],
  { random = Math.random, pickRepeat = oldestRepeat }: { random?: () => number; pickRepeat?: RepeatPicker } = {},
): Suggestion => {
  const met = indexConnections(connections);
  const counts = timesMet(connections);
  const hasMet = (a: string, b: string) => met.has(pairKey(a, b));
  const lastMet = (a: string, b: string) => met.get(pairKey(a, b))?.[0].at;

  // Shuffle, then a stable sort by count: equal counts stay in shuffled order.
  const pool = [...new Set(participants)];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  pool.sort((a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0));

  const groups: string[][] = [];
  while (pool.length > 0) {
    const group = [pool.shift() as string];
    while (group.length < groupSize && pool.length > 0) {
      const fresh = pool.find((candidate) => group.every((member) => !hasMet(candidate, member)));
      const next = fresh ?? pickRepeat(group, pool, lastMet);
      pool.splice(pool.indexOf(next), 1);
      group.push(next);
    }
    groups.push(group);
  }

  // Nobody is left alone: a lone person joins the last pair to make a trio;
  // from a larger group, one member moves over to join them instead.
  const lone = groups.at(-1);
  const previous = groups.at(-2);
  if (lone?.length === 1 && previous) {
    if (previous.length === 2) {
      previous.push(...lone);
      groups.pop();
    } else {
      lone.push(previous.pop() as string);
    }
  }

  return { groups, repeats: groups.map((group) => groupRepeats(group, connections)) };
};
