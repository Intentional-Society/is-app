"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Field } from "@/components/field";
import { FormStatusLine } from "@/components/form-status-line";
import { HelperText } from "@/components/helper-text";
import { SpacePicker } from "@/components/iv/space-picker";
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
import { apiClient } from "@/lib/api";
import { EVENT_VISIBILITIES, EVENT_VISIBILITY_LABELS, type EventVisibility } from "@/lib/events";
import type { IVEntitySummary, IVEventSummary } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";
import { useFormStatus } from "@/lib/use-form-status";

// The organizer's zone, recorded so the wall-clock time survives DST changes
// (docs/design-events.md).
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const NEW_MEETING = {
  title: "",
  startsAtLocal: "",
  endsAtLocal: "",
  location: "",
  miroBoardUrl: "",
  sharedNotesUrl: "",
  description: "",
  visibility: "program" as EventVisibility,
  taggedEntityIds: [] as string[],
};
type Draft = typeof NEW_MEETING;

export function CreateEventDialog({
  entities,
  onCreated,
}: {
  entities: IVEntitySummary[];
  onCreated: (event: IVEventSummary) => void;
}) {
  const router = useRouter();
  const baseId = useId();
  const [open, setOpen] = useState(false);
  // Kept while the dialog is closed, so closing it by accident loses nothing.
  const [draft, setDraft] = useState(NEW_MEETING);
  const set = (change: Partial<Draft>) => setDraft((prev) => ({ ...prev, ...change }));
  const { title, startsAtLocal, endsAtLocal, location, miroBoardUrl, sharedNotesUrl, description, visibility } = draft;
  const { status, submitting, run } = useFormStatus();

  const taggableEntities = entities.filter((e) => e.entityType === "fund" || e.entityType === "venture");

  const create = async () => {
    const startsAt = new Date(startsAtLocal);
    const endsAt = new Date(endsAtLocal);
    if (!title.trim()) throw new Error("Please enter a meeting title.");
    if (Number.isNaN(startsAt.getTime())) throw new Error("Please choose a start date and time.");
    if (Number.isNaN(endsAt.getTime())) throw new Error("Please choose an end date and time.");
    if (endsAt <= startsAt) throw new Error("The meeting must end after it starts.");

    const res = await apiClient.api.iv.meetings.events.$post({
      json: {
        title: title.trim(),
        description: description.trim() || null,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        timeZone: browserTimeZone(),
        location: location.trim() || null,
        visibility,
        miroBoardUrl: miroBoardUrl.trim() || null,
        sharedNotesUrl: sharedNotesUrl.trim() || null,
        taggedEntityIds: draft.taggedEntityIds,
      },
    });
    onCreated((await readJson(res, "Could not schedule meeting.")).event);
  };

  const handleSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!(await run(create))) return;
    setDraft(NEW_MEETING);
    setOpen(false);
    router.refresh();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="secondary" size="sm" />}>Schedule Meeting</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Schedule IV Meeting</DialogTitle>
          <DialogDescription>
            Create a gathering with agenda notes, meeting links, Miro board, and tagged Funds or Ventures.
          </DialogDescription>
        </DialogHeader>

        <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
          <Field label="Title" htmlFor={`${baseId}-title`}>
            <Input
              id={`${baseId}-title`}
              value={title}
              onChange={(e) => set({ title: e.target.value })}
              placeholder="e.g. Monthly Fund Stewardship Sync"
              maxLength={200}
              required
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Starts at" htmlFor={`${baseId}-starts`}>
              <Input
                id={`${baseId}-starts`}
                type="datetime-local"
                value={startsAtLocal}
                onChange={(e) => set({ startsAtLocal: e.target.value })}
                required
              />
            </Field>
            <Field label="Ends at" htmlFor={`${baseId}-ends`}>
              <Input
                id={`${baseId}-ends`}
                type="datetime-local"
                value={endsAtLocal}
                onChange={(e) => set({ endsAtLocal: e.target.value })}
                required
              />
            </Field>
          </div>

          <Field label="Meeting Link or Location" htmlFor={`${baseId}-location`}>
            <Input
              id={`${baseId}-location`}
              value={location}
              onChange={(e) => set({ location: e.target.value })}
              placeholder="https://meet.example.com/... or Zoom room"
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Miro Board URL" htmlFor={`${baseId}-miro`}>
              <Input
                id={`${baseId}-miro`}
                type="url"
                value={miroBoardUrl}
                onChange={(e) => set({ miroBoardUrl: e.target.value })}
                placeholder="https://miro.com/app/board/..."
              />
            </Field>
            <Field label="Shared Notes URL" htmlFor={`${baseId}-notes`}>
              <Input
                id={`${baseId}-notes`}
                type="url"
                value={sharedNotesUrl}
                onChange={(e) => set({ sharedNotesUrl: e.target.value })}
                placeholder="https://docs.google.com/..."
              />
            </Field>
          </div>

          <Field label="Agenda / Description" htmlFor={`${baseId}-description`}>
            <Textarea
              id={`${baseId}-description`}
              rows={3}
              value={description}
              onChange={(e) => set({ description: e.target.value })}
              placeholder="Topics, prep reading, or goals for this meeting…"
            />
          </Field>

          <Field label="Visibility" htmlFor={`${baseId}-visibility`}>
            <Select id={`${baseId}-visibility`} value={visibility} onValueChange={(visibility) => set({ visibility })}>
              {EVENT_VISIBILITIES.map((v) => (
                <option key={v} value={v}>
                  {EVENT_VISIBILITY_LABELS[v]}
                </option>
              ))}
            </Select>
            {visibility === "invitees" ? (
              <HelperText size="xs">IV has no invitee picker yet, so only you are invited.</HelperText>
            ) : null}
          </Field>

          {taggableEntities.length > 0 ? (
            <SpacePicker
              legend="Tag Funds & Ventures"
              spaces={taggableEntities}
              selectedIds={draft.taggedEntityIds}
              onChange={(taggedEntityIds) => set({ taggedEntityIds })}
            />
          ) : null}

          <FormStatusLine status={status} />

          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="secondary" size="sm" disabled={submitting}>
              {submitting ? "Scheduling…" : "Create Meeting"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
