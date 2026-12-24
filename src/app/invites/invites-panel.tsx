"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import { CopyInviteLinkButton } from "@/components/copy-invite-link-button";
import { ErrorText } from "@/components/error-text";
import { InviteStatusBadge } from "@/components/invite-status-badge";
import { MemberChip, MemberTypeahead } from "@/components/member-typeahead";
import { RelationValueButton } from "@/components/relation-value-button";
import { SectionHeading } from "@/components/section-heading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api";
import type { Me, MemberSummary, MyInvite } from "@/lib/api-types";
import { formatDate } from "@/lib/format-date";
import { HINTS_PER_INVITE_LIMIT, MIN_NOTE_LENGTH } from "@/lib/invite-limits";
import { readJson } from "@/lib/read-json";
import { RELATION_VALUE_VISIBILITY_NOTE, RELATION_VALUES, type RelationValue } from "@/lib/relation-value";
import { useIdSet } from "@/lib/use-id-set";

const QUERY_KEY = ["invites", "mine"] as const;

type HintMember = Pick<MemberSummary, "id" | "displayName">;
type CreateBody = { note: string; relationValue: RelationValue | null; hints: string[] };

const fetchMine = async (): Promise<MyInvite[]> =>
  (await readJson(await apiClient.api.invites.mine.$get(), "invites/mine")).invites;

export function InvitesPanel({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [relationValue, setRelationValue] = useState<RelationValue | null>(null);
  const [hints, setHints] = useState<HintMember[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  // Invites whose last revoke failed; the row shows the message until retried.
  const [failedIds, setFailed] = useIdSet();

  const invitesQuery = useQuery({ queryKey: QUERY_KEY, queryFn: fetchMine });
  const refetch = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  const createMutation = useMutation<void, Error, CreateBody>({
    mutationFn: async (json) => {
      const res = await apiClient.api.invites.$post({ json });
      if (res.status === 429) {
        const body = (await res.json().catch(() => ({}))) as { limit?: number };
        throw new Error(
          body.limit
            ? `You already have ${body.limit} active invites. Revoke one first.`
            : "You already have the maximum number of active invites. Revoke one first.",
        );
      }
      if (!res.ok) throw new Error(`Couldn't create invite (${res.status}).`);
    },
    onSuccess: () => {
      setNote("");
      setRelationValue(null);
      setHints([]);
      return refetch();
    },
  });

  const revokeMutation = useMutation<void, Error, string>({
    mutationFn: async (code) => {
      const res = await apiClient.api.invites[":code"].revoke.$post({ param: { code } });
      if (!res.ok) throw new Error(`revoke failed (${res.status})`);
    },
    // After a failure too, which usually means the row is stale. Not awaited on
    // failure, so the error shows at once.
    onSettled: (_data, error) => {
      const pending = refetch();
      return error ? undefined : pending;
    },
  });

  const create = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = note.trim();
    if (trimmed.length < MIN_NOTE_LENGTH) {
      setFormError(`Please write at least ${MIN_NOTE_LENGTH} characters about who you're inviting.`);
      return;
    }
    setFormError(null);
    createMutation.mutate({ note: trimmed, relationValue, hints: hints.map((h) => h.id) });
  };

  const addHint = (m: MemberSummary) => {
    if (hints.length >= HINTS_PER_INVITE_LIMIT) return;
    if (hints.some((h) => h.id === m.id)) return;
    setHints((prev) => [...prev, { id: m.id, displayName: m.displayName }]);
  };

  const removeHint = (id: string) => {
    setHints((prev) => prev.filter((h) => h.id !== id));
  };

  const submitting = createMutation.isPending;
  const excludeFromHints = [me.id, ...hints.map((h) => h.id)];
  const createError = formError ?? (createMutation.isError ? createMutation.error.message : null);

  return (
    <section
      aria-labelledby="invites-heading"
      className="flex w-full max-w-xl flex-col gap-4 rounded border border-border p-4"
    >
      <SectionHeading id="invites-heading">Invite a new member</SectionHeading>
      <p className="text-base text-muted-foreground">
        You can bring others into the IS Web — ideally people <em>already</em> woven into our larger network of
        relationships. If you're their only connection here, make it a strong one.
      </p>
      <form onSubmit={create} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="invite-note">Who are you inviting? (We'll use this to greet them initially.)</Label>
          <Input
            id="invite-note"
            required
            minLength={MIN_NOTE_LENGTH}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            disabled={submitting}
          />
        </div>

        <RelationValuePicker value={relationValue} onChange={setRelationValue} disabled={submitting} />

        <div className="flex flex-col gap-2">
          <MemberTypeahead
            label="Recommendations: Who in this Web do you think they already know?"
            triggerLabel="Add a connection recommendation…"
            selectedIds={hints.map((h) => h.id)}
            excludeIds={excludeFromHints}
            onSelect={addHint}
            disabled={submitting || hints.length >= HINTS_PER_INVITE_LIMIT}
          />
          {hints.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {hints.map((h) => (
                <MemberChip key={h.id} member={h} onRemove={removeHint} disabled={submitting} />
              ))}
            </div>
          )}
          {hints.length >= HINTS_PER_INVITE_LIMIT && (
            <p className="text-sm text-muted-foreground">Up to {HINTS_PER_INVITE_LIMIT} hints per invite.</p>
          )}
        </div>

        <Button type="submit" disabled={submitting} className="self-start">
          {submitting ? "Creating…" : "Create invite"}
        </Button>
        <ErrorText className="text-base">{createError}</ErrorText>
      </form>

      <div className="flex flex-col gap-2">
        <h3 className="text-base font-semibold text-muted-foreground">My Invites</h3>
        <ErrorText>
          {invitesQuery.isError && invitesQuery.data && "Couldn't refresh invites; the list may be out of date."}
        </ErrorText>
        {invitesQuery.isPending ? (
          <p className="text-base text-muted-foreground">Loading…</p>
        ) : invitesQuery.data === undefined ? (
          <ErrorText>Couldn't load invites.</ErrorText>
        ) : invitesQuery.data.length === 0 ? (
          <p className="text-base text-muted-foreground">No invites yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {invitesQuery.data.map((row) => (
              <li
                key={row.code}
                className="flex items-start justify-between gap-3 rounded-xl bg-popover p-3 text-base ring-1 ring-foreground/10"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="text-foreground">{row.note}</p>
                  <div className="flex items-center gap-3">
                    <InviteStatusBadge status={row.status} />
                    <span className="text-sm text-muted-foreground">Expires {formatDate(row.expiresAt)}</span>
                  </div>
                  <ErrorText className="text-xs">
                    {failedIds.has(row.code) && "Couldn't revoke this invite. Try again."}
                  </ErrorText>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <div className="whitespace-nowrap text-base">
                    <span className="text-muted-foreground">Code: </span>
                    <code className="font-mono">{row.code}</code>
                  </div>
                  {row.status === "active" && (
                    <div className="flex gap-2">
                      <CopyInviteLinkButton code={row.code} size="xs" />
                      <ConfirmButton
                        label="Revoke"
                        confirmLabel="Confirm"
                        pendingLabel="Revoking…"
                        // Held while the list refetches, so a row whose revoke failed
                        // because it was out of date isn't offered again before fresh data lands.
                        pending={invitesQuery.isFetching}
                        onConfirm={() => {
                          setFailed(row.code, false);
                          return revokeMutation.mutateAsync(row.code).then(
                            () => undefined,
                            () => setFailed(row.code, true),
                          );
                        }}
                        size="xs"
                        triggerVariant="destructive"
                        cancelVariant="ghost"
                      />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function RelationValuePicker({
  value,
  onChange,
  disabled,
}: {
  value: RelationValue | null;
  onChange: (next: RelationValue | null) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p id="relation-value-heading" className="text-base font-medium leading-none">
        What's your relationship to them?
      </p>
      <fieldset
        className="flex flex-col gap-2 rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10"
        disabled={disabled}
        aria-labelledby="relation-value-heading"
      >
        <div className="flex flex-col gap-2">
          {RELATION_VALUES.map((v) => (
            <RelationValueButton
              key={v}
              value={v}
              selected={value === v}
              onClick={() => onChange(value === v ? null : v)}
            />
          ))}
        </div>
        {value === 1 && (
          <p className="text-sm text-muted-foreground">
            Inviting people you've only met in group settings tends to lead to weak fit. Is this the right time?
          </p>
        )}
        <p className="text-xs text-muted-foreground">Notes: {RELATION_VALUE_VISIBILITY_NOTE}</p>
      </fieldset>
    </div>
  );
}
