import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { isNotNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { toSlug } from "../src/lib/slug.js";
import {
  mixerGroupMembers,
  mixerGroups,
  mixerPairings,
  mixerPeople,
  mixerRoundParticipants,
  mixerRounds,
  mixerSettings,
  profiles,
  programs,
} from "../src/server/schema.js";
import { createNameResolver, csvRecords, personKey, planImport } from "./lib/mixer-import.js";

// One-off import of the "IS Web Program Mixer Tracker" spreadsheet history
// (docs/design-mixer.md). Dry-run by default: prints what it would write and
// everything it could not place. Pass --write to import.
//
//   npx tsx scripts/import-mixer-history.ts --pairs pairs.csv --log log.csv [--matches matches.csv] [--write]

// Sheet names that differ from the member's display name.
const ALIASES: Record<string, string> = {
  Justine: "Justin Navetski",
  JN: "Justin Navetski",
  Steven: "Steve Gorgone",
  Brook: "Brooke",
  James: "James Baker",
  Lyn: "Lyn McDonell",
};
// Sheet programme names that are the same program under an older name.
const PROGRAMME_ALIASES: Record<string, string> = { Casework: "Casework Pod" };
// Past participants with no app account, kept as record-only people.
const GUESTS = ["Pooja", "Yuli"];
// Programmes not listed here default to groups of 4.
const GROUP_SIZES: Record<string, number> = { "gumball machine": 2 };

const { values: args } = parseArgs({
  options: {
    pairs: { type: "string" },
    log: { type: "string" },
    matches: { type: "string" },
    write: { type: "boolean", default: false },
  },
});
if (!args.pairs || !args.log) {
  throw new Error("Usage: import-mixer-history.ts --pairs <csv> --log <csv> [--matches <csv>] [--write]");
}
const { pairs: pairsPath, log: logPath } = args;

config({ path: resolve(process.cwd(), ".env.local") });
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is not set.");
const target = new URL(databaseUrl);
// The import is one multi-statement transaction, which the transaction pooler
// can silently mishandle (docs/strategy-db-transactions.md).
if (args.write && target.port === "6543") {
  throw new Error("Refusing to write through the transaction pooler (port 6543). Use the session pooler (5432).");
}

const read = (path: string, firstColumn: string) =>
  csvRecords(readFileSync(resolve(process.cwd(), path), "utf8"), firstColumn);
const programmeName = (name: string) => PROGRAMME_ALIASES[name.trim()] ?? name.trim();
const programKey = (name: string) =>
  programmeName(name)
    .toLowerCase()
    .replace(/^the\s+/, "");
const log = (line = "") => process.stdout.write(`${line}\n`);

const client = postgres(databaseUrl, { max: 1 });
const db = drizzle(client);

// tsx compiles this file as CommonJS, which has no top-level await.
const main = async () => {
  try {
    const members = (
      await db
        .select({ id: profiles.id, displayName: profiles.displayName })
        .from(profiles)
        .where(isNotNull(profiles.displayName))
    ).map((m) => ({ id: m.id, displayName: m.displayName ?? "" }));
    const resolver = createNameResolver(members, ALIASES, GUESTS);
    const plan = planImport(read(pairsPath, "round"), read(logPath, "programme"), resolver);

    const existingPrograms = new Map((await db.select().from(programs)).map((p) => [programKey(p.name), p]));
    const existingRounds = new Set(
      (await db.select().from(mixerRounds)).map((r) => `${r.programId}|${r.period.toLowerCase()}|${r.year}`),
    );
    const isExisting = (r: (typeof plan.rounds)[number]) => {
      const program = existingPrograms.get(programKey(r.programme));
      return program !== undefined && existingRounds.has(`${program.id}|${r.period.toLowerCase()}|${r.year}`);
    };
    const newRounds = plan.rounds.filter((r) => !isExisting(r));
    const newProgrammes = [...new Set(plan.rounds.map((r) => programmeName(r.programme)))].filter(
      (name) => !existingPrograms.has(programKey(name)),
    );
    const guests = [...plan.people.values()].filter((p) => p.kind === "guest");
    const groups = newRounds.flatMap((r) => r.groups);
    const pairings = groups.flatMap((g) => g.pairings);

    log(`Target database: ${target.hostname}:${target.port}`);
    log(
      `Rounds: ${plan.rounds.length} in the sheet, ${newRounds.length} to import, ${plan.rounds.length - newRounds.length} already imported`,
    );
    log(`Groups: ${groups.length}   Pairings: ${pairings.length} (${pairings.filter((p) => p.met).length} met)`);
    log(
      `People: ${plan.people.size} (${guests.length} record-only: ${guests.map((g) => g.name).join(", ") || "none"})`,
    );
    log(`Programmes to create: ${newProgrammes.join(", ") || "none"}`);

    if (resolver.unmatched.size > 0) {
      log("\nNames not matched to a member (rows naming them are left out):");
      for (const [name, why] of resolver.unmatched) log(`  ${name} — ${why}`);
    }
    if (plan.problems.length > 0) {
      log("\nProblems:");
      for (const problem of plan.problems) log(`  ${problem}`);
    }
    if (args.matches) {
      // The sheet's own "Times matched" is a check on what we rebuilt.
      const differences = read(args.matches, "name").flatMap((row) => {
        const person = resolver.resolve(row.name ?? "");
        const ours = person ? (plan.timesMet.get(personKey(person)) ?? 0) : null;
        const theirs = Number(row["times matched"] || 0);
        return ours === theirs ? [] : [`  ${row.name}: sheet ${theirs}, import ${ours ?? "not matched"}`];
      });
      log(`\nTimes matched vs the sheet: ${differences.length === 0 ? "all agree" : `${differences.length} differ`}`);
      for (const line of differences) log(line);
    }

    if (!args.write) {
      log("\nDry run: nothing written. Pass --write to import.");
    } else if (resolver.unmatched.size > 0) {
      throw new Error("Refusing to write while names are unmatched. Add them to ALIASES or GUESTS and rerun.");
    } else {
      await db.transaction(async (tx) => {
        for (const name of newProgrammes) {
          const [program] = await tx
            .insert(programs)
            .values({ name, slug: toSlug(name) })
            .returning();
          existingPrograms.set(programKey(name), program);
        }
        const programIds = [...new Set(newRounds.map((r) => existingPrograms.get(programKey(r.programme))?.id))];
        for (const programId of programIds) {
          if (!programId) continue;
          const name = [...existingPrograms.entries()].find(([, p]) => p.id === programId)?.[0] ?? "";
          await tx
            .insert(mixerSettings)
            .values({ programId, defaultGroupSize: GROUP_SIZES[name] ?? 4 })
            .onConflictDoNothing();
        }

        const personIds = new Map<string, string>();
        const existingPeople = await tx.select().from(mixerPeople);
        for (const [key, person] of plan.people) {
          const found = existingPeople.find((p) =>
            person.kind === "member" ? p.profileId === person.id : p.name?.toLowerCase() === person.name.toLowerCase(),
          );
          const row =
            found ??
            (
              await tx
                .insert(mixerPeople)
                .values(person.kind === "member" ? { profileId: person.id } : { name: person.name })
                .returning()
            )[0];
          personIds.set(key, row.id);
        }
        const id = (key: string) => personIds.get(key) as string;

        for (const r of newRounds) {
          const programId = existingPrograms.get(programKey(r.programme))?.id as string;
          const [round] = await tx
            .insert(mixerRounds)
            .values({ programId, period: r.period, year: r.year, committedAt: r.date ?? new Date(0) })
            .returning();
          const participants = [...new Set(r.groups.flatMap((g) => g.members))];
          if (participants.length > 0) {
            await tx
              .insert(mixerRoundParticipants)
              .values(participants.map((key) => ({ roundId: round.id, personId: id(key) })));
          }
          for (const [position, g] of r.groups.entries()) {
            const [group] = await tx
              .insert(mixerGroups)
              .values({ roundId: round.id, position, notes: g.notes })
              .returning();
            await tx
              .insert(mixerGroupMembers)
              .values(g.members.map((key) => ({ groupId: group.id, personId: id(key) })));
            if (g.pairings.length === 0) continue;
            await tx.insert(mixerPairings).values(
              g.pairings.map((p) => {
                const [personAId, personBId] = [id(p.a), id(p.b)].sort();
                return { roundId: round.id, groupId: group.id, personAId, personBId, met: p.met, notes: p.notes };
              }),
            );
          }
        }
      });
      log(`\nImported ${newRounds.length} rounds.`);
    }
  } finally {
    await client.end();
  }
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
