"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api";
import type { MixerPerson, MixerProgram } from "@/lib/api-types";
import { readJson } from "@/lib/read-json";

import { SECTION_HEADING, Select } from "./fields";
import { fairnessKey, fetchFairness, fetchMixerPeople, MIXER_PEOPLE_KEY } from "./queries";

const mixer = apiClient.api.admin.mixer;

function PersonSelect({
  id,
  label,
  people,
  value,
  onChange,
}: {
  id: string;
  label: string;
  people: MixerPerson[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="w-56">
        <option value="">Choose…</option>
        {people.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
      </Select>
    </div>
  );
}

// Two questions the sheet's Lookup tab answered: have these two met, and who
// has this person not met yet. People are everyone who has been in a round.
export function MixerLookup({ programs }: { programs: MixerProgram[] }) {
  const peopleQuery = useQuery({ queryKey: MIXER_PEOPLE_KEY, queryFn: fetchMixerPeople });
  const people = peopleQuery.data ?? [];

  if (peopleQuery.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (peopleQuery.isError) return <ErrorText>Couldn't load people.</ErrorText>;
  if (people.length === 0) {
    return <p className="text-sm text-muted-foreground">Nobody has been in a round yet.</p>;
  }

  return (
    <div className="flex flex-col gap-6">
      <PairLookup people={people} />
      <FreshPartners people={people} programs={programs} />
    </div>
  );
}

function PairLookup({ people }: { people: MixerPerson[] }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const ready = a !== "" && b !== "" && a !== b;
  const query = useQuery({
    queryKey: ["admin", "mixer", "pairs", a, b],
    queryFn: async () => readJson(await mixer.pairs[":a"][":b"].$get({ param: { a, b } }), "Couldn't load the pair."),
    enabled: ready,
  });

  return (
    <section className="flex flex-col gap-3 rounded border border-border p-3">
      <h2 className={SECTION_HEADING}>Have these two met?</h2>
      <div className="flex flex-wrap gap-3">
        <PersonSelect id="lookup-a" label="Person A" people={people} value={a} onChange={setA} />
        <PersonSelect id="lookup-b" label="Person B" people={people} value={b} onChange={setB} />
      </div>
      {!ready ? null : query.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : query.isError ? (
        <ErrorText>Couldn't load the pair.</ErrorText>
      ) : query.data.count === 0 ? (
        <p className="text-sm">They have not met.</p>
      ) : (
        <div className="text-sm">
          <p>
            Met {query.data.count} {query.data.count === 1 ? "time" : "times"}, most recently first:
          </p>
          <ul className="list-disc pl-5">
            {query.data.rounds.map((round) => (
              <li key={round}>{round}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function FreshPartners({ people, programs }: { people: MixerPerson[]; programs: MixerProgram[] }) {
  const [personId, setPersonId] = useState("");
  const [programId, setProgramId] = useState(programs[0]?.id ?? "");
  const historyQuery = useQuery({
    queryKey: ["admin", "mixer", "people", personId, "history"],
    queryFn: async () =>
      readJson(await mixer.people[":id"].history.$get({ param: { id: personId } }), "Couldn't load the history."),
    enabled: personId !== "",
  });
  const rosterQuery = useQuery({
    queryKey: fairnessKey(programId),
    queryFn: () => fetchFairness(programId),
    enabled: programId !== "",
  });

  const history = historyQuery.data;
  const met = new Set(history?.pairings.filter((p) => p.met).map((p) => p.partner.id));
  // A roster member with no personId has never been in a round, so is fresh.
  const fresh = (rosterQuery.data ?? []).filter(
    (member) => member.personId !== personId && (member.personId === null || !met.has(member.personId)),
  );

  return (
    <section className="flex flex-col gap-3 rounded border border-border p-3">
      <h2 className={SECTION_HEADING}>Fresh partners for one person</h2>
      <div className="flex flex-wrap gap-3">
        <PersonSelect id="lookup-person" label="Person" people={people} value={personId} onChange={setPersonId} />
        <div className="flex flex-col gap-1">
          <Label htmlFor="lookup-program">Among participants of</Label>
          <Select id="lookup-program" value={programId} onChange={(e) => setProgramId(e.target.value)} className="w-56">
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {personId === "" ? null : historyQuery.isPending || rosterQuery.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : historyQuery.isError || rosterQuery.isError || !history ? (
        <ErrorText>Couldn't load the history.</ErrorText>
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <p>
            Connections so far: <span className="font-semibold tabular-nums">{history.timesMet}</span>
          </p>
          <div>
            <p className="font-semibold">Never met ({fresh.length})</p>
            {fresh.length === 0 ? (
              <p className="text-muted-foreground">Nobody: they have met every participant.</p>
            ) : (
              <p>{fresh.map((member) => member.name).join(", ")}</p>
            )}
          </div>
          {history.pairings.length > 0 && (
            <div>
              <p className="font-semibold">Paired with</p>
              <ul className="list-disc pl-5">
                {history.pairings.map((pairing) => (
                  <li key={pairing.id}>
                    {pairing.partner.name} — {pairing.round}
                    {!pairing.met && " (did not meet)"}
                    {pairing.notes && ` — ${pairing.notes}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
