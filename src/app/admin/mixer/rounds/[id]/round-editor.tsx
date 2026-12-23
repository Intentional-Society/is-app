"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { MixerRoundDetail } from "@/lib/api-types";
import { filledGroups, movePerson, swapPeople, unassigned } from "@/lib/mixer-draft";
import { readJson } from "@/lib/read-json";
import { cn } from "@/lib/utils";

import { Badge, FLAG_LABELS, SECTION_HEADING } from "../../fields";
import { fairnessKey, fetchFairness, MIXER_ERRORS, roundKey } from "../../queries";

const mixer = apiClient.api.admin.mixer;
const ALL_MIXER_QUERIES = ["admin", "mixer"] as const;

// The draft round editor (docs/design-mixer.md): choose who is in, build the
// groups, commit.
export function RoundEditor({ data }: { data: MixerRoundDetail }) {
  return (
    <>
      <ParticipantsPanel data={data} />
      <GroupsPanel data={data} />
      <DeleteDraft roundId={data.round.id} />
    </>
  );
}

function ParticipantsPanel({ data }: { data: MixerRoundDetail }) {
  const roundId = data.round.id;
  const queryClient = useQueryClient();
  const rosterQuery = useQuery({
    queryKey: fairnessKey(data.round.programId),
    queryFn: () => fetchFairness(data.round.programId),
  });
  const roster = rosterQuery.data ?? [];

  // The program's participants, then anyone added by name who isn't one.
  const onRoster = new Set(roster.map((member) => member.profileId));
  const rows = [
    ...roster,
    ...data.participants.flatMap((person) =>
      person.profileId && !onRoster.has(person.profileId)
        ? [{ profileId: person.profileId, name: person.name, timesMet: null, lastRound: null, flag: null }]
        : [],
    ),
  ];

  // Until the admin changes it, the selection is what is saved; a new round
  // starts with the whole roster.
  const saved = data.participants.flatMap((person) => (person.profileId ? [person.profileId] : []));
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const selected = picked ?? new Set(saved.length > 0 ? saved : roster.map((member) => member.profileId));
  const [pasted, setPasted] = useState("");
  const [unplaced, setUnplaced] = useState<{ unmatched: string[]; ambiguous: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = (profileId: string) => {
    const next = new Set(selected);
    if (!next.delete(profileId)) next.add(profileId);
    setPicked(next);
  };

  const saveMutation = useMutation({
    mutationFn: async () =>
      readJson(
        await mixer.rounds[":id"].participants.$put({
          param: { id: roundId },
          json: { profileIds: [...selected], names: pasted.split("\n") },
        }),
        "Couldn't save the participants.",
        MIXER_ERRORS,
      ),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: roundKey(roundId) });
      setPicked(null);
      setError(null);
      setUnplaced({ unmatched: result.unmatched, ambiguous: result.ambiguous });
      // Leave only the names that still need fixing.
      setPasted([...result.unmatched, ...result.ambiguous].join("\n"));
    },
    onError: (err) => setError(err.message),
  });

  return (
    <section className="flex flex-col gap-3 rounded border border-border p-3">
      <h3 className={SECTION_HEADING}>Participants</h3>
      {rosterQuery.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : rosterQuery.isError ? (
        <ErrorText>Couldn't load the program's participants.</ErrorText>
      ) : (
        <>
          <div className="flex items-center gap-2 text-sm">
            <span>
              {selected.size} of {rows.length} selected
            </span>
            <Button type="button" size="xs" onClick={() => setPicked(new Set(rows.map((r) => r.profileId)))}>
              Select all
            </Button>
            <Button type="button" size="xs" onClick={() => setPicked(new Set())}>
              Select none
            </Button>
          </div>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              This program has no participants yet. Paste names below, or add participants to the program.
            </p>
          ) : (
            <ul className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
              {rows.map((row) => (
                <li key={row.profileId}>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selected.has(row.profileId)}
                      onChange={() => toggle(row.profileId)}
                    />
                    <span>{row.name}</span>
                    {row.timesMet !== null && (
                      <span className="text-muted-foreground tabular-nums" title={row.lastRound ?? "Never in a round"}>
                        {row.timesMet}
                      </span>
                    )}
                    {row.flag && <Badge>{FLAG_LABELS[row.flag]}</Badge>}
                  </label>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            The number is each person's connections so far, across all mixer programs.
          </p>
        </>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="mixer-paste">Paste a list of names, one per line</Label>
        <Textarea
          id="mixer-paste"
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          rows={3}
          placeholder="Adds these members to the selection above"
        />
      </div>
      {unplaced && unplaced.unmatched.length > 0 && (
        <ErrorText>No member is called: {unplaced.unmatched.join(", ")}</ErrorText>
      )}
      {unplaced && unplaced.ambiguous.length > 0 && (
        <ErrorText>More than one member is called: {unplaced.ambiguous.join(", ")}</ErrorText>
      )}

      <Button
        type="button"
        variant="secondary"
        className="self-start"
        disabled={saveMutation.isPending}
        onClick={() => saveMutation.mutate()}
      >
        {saveMutation.isPending ? "Saving…" : "Save participants"}
      </Button>
      <ErrorText>{error}</ErrorText>
    </section>
  );
}

function GroupsPanel({ data }: { data: MixerRoundDetail }) {
  const roundId = data.round.id;
  const queryClient = useQueryClient();
  const names = new Map(data.participants.map((person) => [person.id, person.name]));
  const savedGroups = filledGroups(data.groups.map((group) => group.memberIds));

  // Until the admin edits them, the groups are what is saved. Either way,
  // without anyone who has since been dropped from the participants.
  const [draft, setDraft] = useState<string[][] | null>(null);
  const groups = (draft ?? savedGroups).map((group) => group.filter((id) => names.has(id)));
  const filled = filledGroups(groups);
  const loose = unassigned([...names.keys()], groups);
  const unsaved = JSON.stringify(filled) !== JSON.stringify(savedGroups);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Re-checked whenever the groups change, saved or not.
  const checksQuery = useQuery({
    queryKey: ["admin", "mixer", "check", roundId, filled],
    queryFn: async () =>
      (
        await readJson(
          await mixer.rounds[":id"].check.$post({ param: { id: roundId }, json: { groups: filled } }),
          "Couldn't check the groups.",
        )
      ).checks,
    enabled: filled.length > 0,
  });

  const edit = (next: string[][]) => {
    setDraft(next);
    setSelected(null);
    setError(null);
  };
  const pick = (person: string) => {
    if (selected === null) setSelected(person);
    else if (selected === person) setSelected(null);
    else edit(swapPeople(groups, selected, person));
  };

  const saveGroups = async () =>
    readJson(
      await mixer.rounds[":id"].groups.$put({ param: { id: roundId }, json: { groups: filled } }),
      "Couldn't save the groups.",
      MIXER_ERRORS,
    );

  const suggestMutation = useMutation({
    mutationFn: async () =>
      readJson(
        await mixer.rounds[":id"].suggest.$post({ param: { id: roundId } }),
        "Couldn't suggest groups.",
        MIXER_ERRORS,
      ),
    onSuccess: (result) => edit(result.groups),
    onError: (err) => setError(err.message),
  });

  const saveMutation = useMutation({
    mutationFn: saveGroups,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: roundKey(roundId) });
      edit(filled);
    },
    onError: (err) => setError(err.message),
  });

  const commit = async () => {
    try {
      await saveGroups();
      await readJson(
        await mixer.rounds[":id"].commit.$post({ param: { id: roundId } }),
        "Couldn't commit.",
        MIXER_ERRORS,
      );
      // The round page swaps to the committed view; lists and counts change too.
      await queryClient.invalidateQueries({ queryKey: ALL_MIXER_QUERIES });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't commit.");
    }
  };

  const busy = suggestMutation.isPending || saveMutation.isPending;
  const canCommit = filled.length > 0 && filled.every((group) => group.length >= 2);
  let filledIndex = 0;

  const chip = (person: string) => (
    <button
      key={person}
      type="button"
      aria-pressed={selected === person}
      onClick={() => pick(person)}
      className={cn(
        "cursor-pointer rounded-full border px-2.5 py-0.5 text-sm",
        selected === person ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted",
      )}
    >
      {names.get(person)}
    </button>
  );

  return (
    <section className="flex flex-col gap-3 rounded border border-border p-3">
      <h3 className={SECTION_HEADING}>Groups</h3>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={busy || names.size < 2}
          onClick={() => suggestMutation.mutate()}
        >
          {suggestMutation.isPending ? "Suggesting…" : "Suggest"}
        </Button>
        <Button type="button" disabled={busy} onClick={() => edit([...groups, []])}>
          Add group
        </Button>
        <Button type="button" disabled={busy || groups.length === 0} onClick={() => edit([])}>
          Clear
        </Button>
        <Button type="button" disabled={busy || !unsaved} onClick={() => saveMutation.mutate()}>
          {saveMutation.isPending ? "Saving…" : "Save draft"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Suggest groups the saved participants in {data.round.defaultGroupSize}s, people with the fewest connections
        first. To change a group, select a person, then select another to swap them, or choose Move here.
      </p>

      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">No groups yet.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {groups.map((group, index) => {
            const check = group.length > 0 ? checksQuery.data?.[filledIndex++] : undefined;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: groups have no identity but their position
              <li key={index} className="flex flex-col gap-1.5 rounded border border-border/60 p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">Group {index + 1}</span>
                  {group.map(chip)}
                  {selected && !group.includes(selected) && (
                    <Button type="button" size="xs" onClick={() => edit(movePerson(groups, selected, index))}>
                      Move here
                    </Button>
                  )}
                  {group.length === 0 ? (
                    <span className="text-sm text-muted-foreground">Empty</span>
                  ) : !check ? (
                    <span className="text-xs text-muted-foreground">
                      {checksQuery.isError ? "Not checked" : "Checking…"}
                    </span>
                  ) : check.repeats.length === 0 ? (
                    <Badge tone="good">All new</Badge>
                  ) : (
                    <Badge tone="bad">
                      {check.repeats.length === 1 ? "1 repeat" : `${check.repeats.length} repeats`}
                    </Badge>
                  )}
                </div>
                {check && check.repeats.length > 0 && (
                  <ul className="text-xs text-destructive">
                    {check.repeats.map((repeat) => (
                      <li key={`${repeat.a}-${repeat.b}`}>
                        {names.get(repeat.a)} and {names.get(repeat.b)} met before in {repeat.rounds.join(", ")}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">Not in a group ({loose.length})</span>
        {loose.map(chip)}
        {selected && !loose.includes(selected) && (
          <Button type="button" size="xs" onClick={() => edit(movePerson(groups, selected, null))}>
            Move here
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <ConfirmButton
          label="Commit round"
          confirmLabel="Yes, commit"
          pendingLabel="Committing…"
          disabled={busy || !canCommit}
          onConfirm={commit}
        />
        <span className="text-xs text-muted-foreground">
          Commit records every pair in every group as having met. Afterwards you can mark the pairs who didn't.
        </span>
      </div>
      <ErrorText>{error}</ErrorText>
    </section>
  );
}

function DeleteDraft({ roundId }: { roundId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    try {
      await readJson(
        await mixer.rounds[":id"].$delete({ param: { id: roundId } }),
        "Couldn't delete the draft.",
        MIXER_ERRORS,
      );
      router.push("/admin/mixer");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete the draft.");
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ConfirmButton
        label="Delete draft"
        confirmLabel="Yes, delete draft"
        pendingLabel="Deleting…"
        triggerVariant="secondary"
        size="sm"
        onConfirm={remove}
      />
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
