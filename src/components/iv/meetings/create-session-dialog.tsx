"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import { IV_VISIBILITIES, type IVEntitySummary, type IVSessionSummary, type IVVisibility } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";

const VISIBILITY_LABELS: Record<IVVisibility, string> = {
  iv_internal: "IV Internal",
  is_web_public: "IS Web Public",
  public: "Public",
  members_only: "Entity Members Only",
  private: "Private (Host Only)",
};

export function CreateSessionDialog({
  entities,
  onCreated,
}: {
  entities: IVEntitySummary[];
  onCreated: (session: IVSessionSummary) => void;
}) {
  const router = useRouter();
  const baseId = useId();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [startsAtLocal, setStartsAtLocal] = useState("");
  const [endsAtLocal, setEndsAtLocal] = useState("");
  const [locationOrUrl, setLocationOrUrl] = useState("");
  const [miroBoardUrl, setMiroBoardUrl] = useState("");
  const [sharedNotesUrl, setSharedNotesUrl] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<IVVisibility>("iv_internal");
  const [taggedEntityIds, setTaggedEntityIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const taggableEntities = entities.filter((e) => e.entityType === "fund" || e.entityType === "venture");

  function toggleEntity(entityId: string) {
    setTaggedEntityIds((prev) =>
      prev.includes(entityId) ? prev.filter((id) => id !== entityId) : [...prev, entityId],
    );
  }

  function resetForm() {
    setTitle("");
    setStartsAtLocal("");
    setEndsAtLocal("");
    setLocationOrUrl("");
    setMiroBoardUrl("");
    setSharedNotesUrl("");
    setDescription("");
    setVisibility("iv_internal");
    setTaggedEntityIds([]);
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError("Please enter a session title.");
      return;
    }
    if (!startsAtLocal) {
      setError("Please choose a start date and time.");
      return;
    }
    const startsAtDate = new Date(startsAtLocal);
    if (Number.isNaN(startsAtDate.getTime())) {
      setError("Start date/time is invalid.");
      return;
    }
    let endsAtIso: string | null = null;
    if (endsAtLocal) {
      const endsAtDate = new Date(endsAtLocal);
      if (Number.isNaN(endsAtDate.getTime())) {
        setError("End date/time is invalid.");
        return;
      }
      endsAtIso = endsAtDate.toISOString();
    }

    setSubmitting(true);
    try {
      const data = await readJson(
        await apiClient.api.iv.meetings.sessions.$post({
          json: {
            title: title.trim(),
            description: description.trim() || null,
            startsAt: startsAtDate.toISOString(),
            endsAt: endsAtIso,
            locationOrUrl: locationOrUrl.trim() || null,
            visibility,
            miroBoardUrl: miroBoardUrl.trim() || null,
            sharedNotesUrl: sharedNotesUrl.trim() || null,
            taggedEntityIds,
          },
        }),
        "Could not schedule session.",
      );
      onCreated(data.session);
      resetForm();
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not schedule session.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setError(null);
      }}
    >
      <DialogTrigger render={<Button type="button" variant="secondary" size="sm" />}>Schedule Session</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Schedule IV Session</DialogTitle>
          <DialogDescription>
            Create a gathering with agenda notes, meeting links, Miro board, and tagged Funds or Ventures.
          </DialogDescription>
        </DialogHeader>

        <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${baseId}-title`}>Title</Label>
            <Input
              id={`${baseId}-title`}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Monthly Fund Stewardship Sync"
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${baseId}-starts`}>Starts at</Label>
              <Input
                id={`${baseId}-starts`}
                type="datetime-local"
                value={startsAtLocal}
                onChange={(e) => setStartsAtLocal(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${baseId}-ends`}>Ends at (optional)</Label>
              <Input
                id={`${baseId}-ends`}
                type="datetime-local"
                value={endsAtLocal}
                onChange={(e) => setEndsAtLocal(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${baseId}-location`}>Meeting Link or Location</Label>
            <Input
              id={`${baseId}-location`}
              value={locationOrUrl}
              onChange={(e) => setLocationOrUrl(e.target.value)}
              placeholder="https://meet.example.com/... or Zoom room"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${baseId}-miro`}>Miro Board URL</Label>
              <Input
                id={`${baseId}-miro`}
                type="url"
                value={miroBoardUrl}
                onChange={(e) => setMiroBoardUrl(e.target.value)}
                placeholder="https://miro.com/app/board/..."
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${baseId}-notes`}>Shared Notes URL</Label>
              <Input
                id={`${baseId}-notes`}
                type="url"
                value={sharedNotesUrl}
                onChange={(e) => setSharedNotesUrl(e.target.value)}
                placeholder="https://docs.google.com/..."
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${baseId}-description`}>Agenda / Description</Label>
            <Textarea
              id={`${baseId}-description`}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Topics, prep reading, or goals for this session…"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${baseId}-visibility`}>Visibility</Label>
            <select
              id={`${baseId}-visibility`}
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as IVVisibility)}
              className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {IV_VISIBILITIES.map((v) => (
                <option key={v} value={v}>
                  {VISIBILITY_LABELS[v]}
                </option>
              ))}
            </select>
          </div>

          {taggableEntities.length > 0 ? (
            <fieldset className="flex flex-col gap-1.5">
              <legend className="text-sm font-medium">Tag Funds &amp; Ventures</legend>
              <div className="grid max-h-36 gap-1.5 overflow-y-auto rounded-lg border border-border bg-background p-2.5 sm:grid-cols-2">
                {taggableEntities.map((entity) => {
                  const checked = taggedEntityIds.includes(entity.id);
                  return (
                    <label key={entity.id} className="flex cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleEntity(entity.id)}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      <span className="truncate">
                        {entity.title} <span className="capitalize text-muted-foreground">({entity.entityType})</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : null}

          {error ? <p className="text-xs text-destructive">{error}</p> : null}

          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="secondary" size="sm" disabled={submitting}>
              {submitting ? "Scheduling…" : "Create Session"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
