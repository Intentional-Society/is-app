// Pure planning for scripts/import-mixer-history.ts: turns the mixer
// spreadsheet's CSV exports into rounds, groups and pairings, and reports
// everything it could not place. No database access here.

// RFC 4180: quoted fields may hold commas, doubled quotes and newlines.
export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
};

// Rows as objects keyed by the trimmed, lower-cased header. The header is the
// first row starting with `firstColumn`; the sheet's tabs carry a description
// line above it.
export const csvRecords = (text: string, firstColumn: string): Record<string, string>[] => {
  const all = parseCsv(text);
  const at = all.findIndex((r) => r[0].trim().toLowerCase() === firstColumn);
  if (at < 0) throw new Error(`No header row starting with "${firstColumn}"`);
  const keys = all[at].map((h) => h.trim().toLowerCase());
  return all.slice(at + 1).map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
};

const norm = (s: string): string => s.trim().replace(/\s+/g, " ").toLowerCase();

export type RoundKey = { programme: string; period: string; year: number };

// "Gumball Machine · Q4 2026" or "Presence Pod · 17 May 2026". The period is
// whatever precedes the year.
export const parseRoundName = (name: string): RoundKey | null => {
  const [programme, when, ...rest] = name.split("·").map((s) => s.trim());
  if (!programme || !when || rest.length > 0) return null;
  const match = when.match(/^(.*?)\s*(\d{4})$/);
  if (!match || match[1] === "") return null;
  return { programme, period: match[1].trim(), year: Number(match[2]) };
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// When the round happened, for ordering "most recent first": the start of a
// quarter or month, or the day itself. Null when the period is unreadable.
export const periodDate = (period: string, year: number): Date | null => {
  const p = norm(period);
  const quarter = p.match(/^q([1-4])$/);
  if (quarter) return new Date(Date.UTC(year, (Number(quarter[1]) - 1) * 3, 1));
  const dayMonth = p.match(/^(?:(\d{1,2})\s+)?([a-z]{3,})$/);
  if (!dayMonth) return null;
  const month = MONTHS.indexOf(dayMonth[2].slice(0, 3));
  if (month < 0) return null;
  return new Date(Date.UTC(year, month, Number(dayMonth[1] ?? 1)));
};

export type Member = { id: string; displayName: string };
export type Resolved = { kind: "member"; id: string; displayName: string } | { kind: "guest"; name: string };

export type NameResolver = {
  resolve: (name: string) => Resolved | null;
  unmatched: Map<string, "unknown" | "ambiguous">;
};

// A sheet name matches, in order: a record-only guest, an alias, a member's
// full display name, then a first name only one member has. Case-insensitive.
export const createNameResolver = (
  members: Member[],
  aliases: Record<string, string>,
  guests: string[],
): NameResolver => {
  const byFull = new Map<string, Member[]>();
  const byFirst = new Map<string, Member[]>();
  const add = (map: Map<string, Member[]>, key: string, m: Member) => map.set(key, [...(map.get(key) ?? []), m]);
  for (const m of members) {
    add(byFull, norm(m.displayName), m);
    add(byFirst, norm(m.displayName).split(" ")[0], m);
  }
  const aliasMap = new Map(Object.entries(aliases).map(([k, v]) => [norm(k), norm(v)]));
  const guestMap = new Map(guests.map((g) => [norm(g), g.trim()]));
  const unmatched = new Map<string, "unknown" | "ambiguous">();

  const resolve = (raw: string): Resolved | null => {
    const guest = guestMap.get(norm(raw));
    if (guest) return { kind: "guest", name: guest };
    const key = aliasMap.get(norm(raw)) ?? norm(raw);
    const hits = byFull.get(key) ?? byFirst.get(key) ?? [];
    if (hits.length === 1) return { kind: "member", id: hits[0].id, displayName: hits[0].displayName };
    unmatched.set(raw.trim(), hits.length > 1 ? "ambiguous" : "unknown");
    return null;
  };
  return { resolve, unmatched };
};

// A stable key for a resolved person, shared by every row that names them.
export const personKey = (p: Resolved): string => (p.kind === "member" ? `member:${p.id}` : `guest:${norm(p.name)}`);

export type PlannedPairing = { a: string; b: string; met: boolean; notes: string | null };
// fromPairs: built from Program Pairs rows because the Round Log had no row.
export type PlannedGroup = { members: string[]; notes: string | null; pairings: PlannedPairing[]; fromPairs: boolean };
export type PlannedRound = RoundKey & { name: string; date: Date | null; groups: PlannedGroup[] };

export type ImportPlan = {
  rounds: PlannedRound[];
  people: Map<string, Resolved>;
  problems: string[];
  timesMet: Map<string, number>;
};

const splitMembers = (cell: string): string[] =>
  cell
    .split(/[,;\n]|\s+&\s+|\s+\+\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

const isYes = (v: string): boolean => ["yes", "y", "true"].includes(norm(v));

// Groups come from the Round Log (it carries the group notes); each Program
// Pairs row attaches to the group holding both people. A round with no log
// rows gets its groups from the pairs themselves: people linked by pairings.
export const planImport = (
  pairRows: Record<string, string>[],
  logRows: Record<string, string>[],
  resolver: NameResolver,
): ImportPlan => {
  const problems: string[] = [];
  const people = new Map<string, Resolved>();
  const rounds = new Map<string, PlannedRound>();

  const person = (name: string): string | null => {
    const resolved = resolver.resolve(name);
    if (!resolved) return null;
    const key = personKey(resolved);
    people.set(key, resolved);
    return key;
  };
  const round = (name: string): PlannedRound | null => {
    const key = parseRoundName(name);
    if (!key) {
      problems.push(`Unreadable round name: "${name}"`);
      return null;
    }
    const id = `${norm(key.programme)}|${norm(key.period)}|${key.year}`;
    let r = rounds.get(id);
    if (!r) {
      r = { ...key, name: name.trim(), date: periodDate(key.period, key.year), groups: [] };
      if (!r.date) problems.push(`Can't date round "${name}" from its period; it will sort last`);
      rounds.set(id, r);
    }
    return r;
  };

  for (const row of logRows) {
    const r = round(`${row.programme} · ${row.when}`);
    if (!r) continue;
    const members = [...new Set(splitMembers(row.members ?? "").map(person))];
    if (members.includes(null)) continue; // reported by the resolver
    if (members.length < 2) {
      problems.push(`Round Log group with fewer than 2 people in "${r.name}": "${row.members}"`);
      continue;
    }
    r.groups.push({ members: members as string[], notes: row.notes || null, pairings: [], fromPairs: false });
  }

  const seen = new Set<string>();
  for (const row of pairRows) {
    const r = round(row.round ?? "");
    const a = person(row["person a"] ?? "");
    const b = person(row["person b"] ?? "");
    if (!r || !a || !b) continue;
    if (a === b) {
      problems.push(`Pair of one person in "${r.name}": ${row["person a"]}`);
      continue;
    }
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const dupKey = `${r.name}|${lo}|${hi}`;
    if (seen.has(dupKey)) {
      problems.push(`Duplicate pair in "${r.name}": ${row["person a"]} + ${row["person b"]}`);
      continue;
    }
    seen.add(dupKey);
    const pairing = { a: lo, b: hi, met: isYes(row["met?"] ?? ""), notes: row.notes || null };

    let group = r.groups.find((g) => g.members.includes(lo) && g.members.includes(hi));
    if (!group) {
      const touching = r.groups.filter((g) => g.members.includes(lo) || g.members.includes(hi));
      if (touching.some((g) => !g.fromPairs)) {
        problems.push(`Pair not in any Round Log group of "${r.name}": ${row["person a"]} + ${row["person b"]}`);
        continue;
      }
      // Merge the pairs-derived groups this pair links, or start a new one.
      group = { members: [lo, hi], notes: null, pairings: [], fromPairs: true };
      for (const g of touching) {
        group.members.push(...g.members);
        group.pairings.push(...g.pairings);
        r.groups.splice(r.groups.indexOf(g), 1);
      }
      group.members = [...new Set(group.members)];
      r.groups.push(group);
    }
    group.pairings.push(pairing);
  }

  // People linked by pairings are one group only when every pair among them
  // met (a pod). Otherwise they are separate pairs that share a person, as
  // when someone has two Gumball partners in one period.
  for (const r of rounds.values()) {
    r.groups = r.groups.flatMap((g) =>
      !g.fromPairs || g.pairings.length === (g.members.length * (g.members.length - 1)) / 2
        ? [g]
        : g.pairings.map((p) => ({ members: [p.a, p.b], notes: null, pairings: [p], fromPairs: true })),
    );
  }

  // The Round Log repeats a pair's own note on its one-pair group.
  for (const r of rounds.values()) {
    for (const g of r.groups) {
      if (g.pairings.length === 1 && g.notes === g.pairings[0].notes) g.notes = null;
    }
  }

  const timesMet = new Map<string, number>();
  for (const r of rounds.values()) {
    for (const g of r.groups) {
      const expected = (g.members.length * (g.members.length - 1)) / 2;
      if (g.pairings.length !== expected) {
        problems.push(
          `Group of ${g.members.length} in "${r.name}" has ${g.pairings.length} pairings, expected ${expected}`,
        );
      }
      for (const p of g.pairings) {
        if (!p.met) continue;
        timesMet.set(p.a, (timesMet.get(p.a) ?? 0) + 1);
        timesMet.set(p.b, (timesMet.get(p.b) ?? 0) + 1);
      }
    }
  }

  return { rounds: [...rounds.values()], people, problems, timesMet };
};
