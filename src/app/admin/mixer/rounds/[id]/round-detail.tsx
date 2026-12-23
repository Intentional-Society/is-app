"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/api";
import type { MixerRoundDetail } from "@/lib/api-types";
import { readJson } from "@/lib/read-json";

import { SECTION_HEADING } from "../../fields";
import { MIXER_ERRORS } from "../../queries";

const mixer = apiClient.api.admin.mixer;
// A who-met change moves the counts on every mixer screen.
const ALL_MIXER_QUERIES = ["admin", "mixer"] as const;

// A text field that saves on its own button, shown once the text differs
// from what is stored.
function NoteField({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string | null;
  onSave: (notes: string) => Promise<unknown>;
}) {
  const [text, setText] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => onSave(text),
    onSuccess: () => setError(null),
    onError: (err) => setError(err.message),
  });
  const changed = text.trim() !== (value ?? "");

  return (
    <div className="flex flex-1 flex-col gap-1">
      <div className="flex items-center gap-2">
        <Input aria-label={label} value={text} onChange={(e) => setText(e.target.value)} placeholder={label} />
        {changed && (
          <Button type="button" size="sm" disabled={mutation.isPending} onClick={() => mutation.mutate()}>
            Save
          </Button>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

// A committed round: its groups, and for each pair whether they met.
export function RoundDetail({ data }: { data: MixerRoundDetail }) {
  const queryClient = useQueryClient();
  const names = new Map(data.participants.map((person) => [person.id, person.name]));
  const [error, setError] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ALL_MIXER_QUERIES });

  const updatePairing = async (id: string, json: { met?: boolean; notes?: string }) => {
    await readJson(await mixer.pairings[":id"].$patch({ param: { id }, json }), "Couldn't save.", MIXER_ERRORS);
    await refresh();
  };
  const updateGroup = async (id: string, notes: string) => {
    await readJson(
      await mixer.groups[":id"].$patch({ param: { id }, json: { notes } }),
      "Couldn't save.",
      MIXER_ERRORS,
    );
    await refresh();
  };

  const metMutation = useMutation({
    mutationFn: (vars: { id: string; met: boolean }) => updatePairing(vars.id, { met: vars.met }),
    onSuccess: () => setError(null),
    onError: (err) => setError(err.message),
  });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Every pair starts as having met. Untick the pairs who didn't: they stay free to be matched again.
      </p>
      <ErrorText>{error}</ErrorText>
      {data.groups.map((group, index) => (
        <section key={group.id} className="flex flex-col gap-2 rounded border border-border p-3">
          <h3 className={SECTION_HEADING}>Group {index + 1}</h3>
          <p className="text-sm">{group.memberIds.map((id) => names.get(id)).join(", ")}</p>
          <NoteField
            label="Note about the group"
            value={group.notes}
            onSave={(notes) => updateGroup(group.id, notes)}
          />

          <ul className="flex flex-col gap-1.5 text-sm">
            {data.pairings
              .filter((pairing) => pairing.groupId === group.id)
              .map((pairing) => (
                <li key={pairing.id} className="flex flex-wrap items-center gap-3">
                  <label className="flex min-w-56 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={pairing.met}
                      disabled={metMutation.isPending}
                      onChange={(e) => metMutation.mutate({ id: pairing.id, met: e.target.checked })}
                    />
                    <span>
                      {names.get(pairing.personAId)} and {names.get(pairing.personBId)} met
                    </span>
                  </label>
                  <NoteField
                    label="Note about this pair"
                    value={pairing.notes}
                    onSave={(notes) => updatePairing(pairing.id, { notes })}
                  />
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
