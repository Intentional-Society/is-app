"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Field } from "@/components/field";
import { FormStatusLine } from "@/components/form-status-line";
import { AccessSelect } from "@/components/iv/access-select";
import { SpacePicker } from "@/components/iv/space-picker";
import { MemberChip, MemberTypeahead } from "@/components/member-typeahead";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { AccessAudience } from "@/lib/access";
import { apiClient } from "@/lib/api";
import type { MemberSummary } from "@/lib/api-types";
import type { IVDecisionSummary, IVEntitySummary, IVEventSummary } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";
import { useFormStatus } from "@/lib/use-form-status";

const NEW_DECISION = {
  summary: "",
  rationale: "",
  decidedAtLocal: "",
  eventId: "",
  visibility: "program" as AccessAudience,
  taggedEntityIds: [] as string[],
  participants: [] as MemberSummary[],
};
type Draft = typeof NEW_DECISION;

export function CreateDecisionDialog({
  entities,
  events,
  onCreated,
}: {
  entities: IVEntitySummary[];
  events: IVEventSummary[];
  onCreated: (decision: IVDecisionSummary) => void;
}) {
  const router = useRouter();
  const baseId = useId();
  const [open, setOpen] = useState(false);
  // Kept while the dialog is closed, so closing it by accident loses nothing.
  const [draft, setDraft] = useState(NEW_DECISION);
  const set = (change: Partial<Draft>) => setDraft((prev) => ({ ...prev, ...change }));
  const { summary, rationale, decidedAtLocal, eventId, visibility, taggedEntityIds, participants } = draft;
  const { status, submitting, run } = useFormStatus();

  const taggableEntities = entities.filter((e) => e.entityType === "fund" || e.entityType === "venture");

  const create = async () => {
    const decidedAt = decidedAtLocal ? new Date(decidedAtLocal) : null;
    if (!summary.trim()) throw new Error("Please enter a decision summary.");
    if (decidedAt && Number.isNaN(decidedAt.getTime())) throw new Error("Decision date/time is invalid.");
    if (visibility === "entities" && taggedEntityIds.length === 0) {
      throw new Error("Tag at least one space, or choose who else can see this.");
    }
    const res = await apiClient.api.iv.meetings.decisions.$post({
      json: {
        summary: summary.trim(),
        rationale: rationale.trim() || null,
        decidedAt: decidedAt?.toISOString() ?? null,
        eventId: eventId || null,
        taggedEntityIds,
        participantIds: participants.map((p) => p.id),
        // "Members of" means the tagged spaces' members.
        access: { audience: visibility },
      },
    });
    onCreated((await readJson(res, "Could not log decision.")).decision);
  };

  const handleSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!(await run(create))) return;
    setDraft(NEW_DECISION);
    setOpen(false);
    router.refresh();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="primary" size="sm" />}>Log Decision</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Log Governance Decision</DialogTitle>
          <DialogDescription>
            Record a decision, rationale, participating members, and cross-tagged Funds or Ventures.
          </DialogDescription>
        </DialogHeader>

        <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
          <Field label="Decision Summary" htmlFor={`${baseId}-summary`}>
            <Input
              id={`${baseId}-summary`}
              value={summary}
              onChange={(e) => set({ summary: e.target.value })}
              placeholder="e.g. Approved Phase 1 allocation of $15,000 for Regenerative Seed Lab"
              maxLength={500}
              required
            />
          </Field>

          <Field label={<>Rationale &amp; Context</>} htmlFor={`${baseId}-rationale`}>
            <Textarea
              id={`${baseId}-rationale`}
              rows={3}
              value={rationale}
              onChange={(e) => set({ rationale: e.target.value })}
              placeholder="Why this decision was made, open conditions, or next steps…"
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Decided at (optional)" htmlFor={`${baseId}-decided`}>
              <Input
                id={`${baseId}-decided`}
                type="datetime-local"
                value={decidedAtLocal}
                onChange={(e) => set({ decidedAtLocal: e.target.value })}
              />
            </Field>
            <Field label="Visibility" htmlFor={`${baseId}-visibility`}>
              <AccessSelect
                id={`${baseId}-visibility`}
                value={visibility}
                onChange={(visibility) => set({ visibility })}
                entitiesLabel="Members of the tagged spaces"
              />
            </Field>
          </div>

          {events.length > 0 ? (
            <Field label="Linked Meeting (optional)" htmlFor={`${baseId}-event`}>
              <Select id={`${baseId}-event`} value={eventId} onValueChange={(eventId) => set({ eventId })}>
                <option value="">No linked meeting</option>
                {events.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}

          <div className="flex flex-col gap-2">
            <MemberTypeahead
              label="Participants"
              triggerLabel="Add decision participants…"
              selectedIds={participants.map((p) => p.id)}
              onSelect={(member) => {
                set({ participants: [...participants.filter((p) => p.id !== member.id), member] });
              }}
              disabled={submitting}
            />
            {participants.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {participants.map((p) => (
                  <MemberChip
                    key={p.id}
                    member={p}
                    disabled={submitting}
                    onRemove={(id) => set({ participants: participants.filter((m) => m.id !== id) })}
                  />
                ))}
              </div>
            ) : null}
          </div>

          {taggableEntities.length > 0 ? (
            <SpacePicker
              legend="Tag Funds & Ventures"
              spaces={taggableEntities}
              selectedIds={taggedEntityIds}
              onChange={(taggedEntityIds) => set({ taggedEntityIds })}
            />
          ) : null}

          <FormStatusLine status={status} />

          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="secondary" size="sm" disabled={submitting}>
              {submitting ? "Logging…" : "Save Decision"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
