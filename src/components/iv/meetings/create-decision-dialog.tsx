"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { MemberSummary } from "@/lib/api-types";
import {
  IV_VISIBILITIES,
  type IVDecisionSummary,
  type IVEntitySummary,
  type IVSessionSummary,
  type IVVisibility,
} from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";

const VISIBILITY_LABELS: Record<IVVisibility, string> = {
  iv_internal: "IV Internal",
  is_web_public: "IS Web Public",
  public: "Public",
  members_only: "Entity Members Only",
  private: "Private",
};

export function CreateDecisionDialog({
  entities,
  sessions,
  onCreated,
}: {
  entities: IVEntitySummary[];
  sessions: IVSessionSummary[];
  onCreated: (decision: IVDecisionSummary) => void;
}) {
  const router = useRouter();
  const baseId = useId();
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState("");
  const [rationale, setRationale] = useState("");
  const [decidedAtLocal, setDecidedAtLocal] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [visibility, setVisibility] = useState<IVVisibility>("iv_internal");
  const [taggedEntityIds, setTaggedEntityIds] = useState<string[]>([]);
  const [participants, setParticipants] = useState<MemberSummary[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const taggableEntities = entities.filter((e) => e.entityType === "fund" || e.entityType === "venture");

  function toggleEntity(entityId: string) {
    setTaggedEntityIds((prev) =>
      prev.includes(entityId) ? prev.filter((id) => id !== entityId) : [...prev, entityId],
    );
  }

  function resetForm() {
    setSummary("");
    setRationale("");
    setDecidedAtLocal("");
    setSessionId("");
    setVisibility("iv_internal");
    setTaggedEntityIds([]);
    setParticipants([]);
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!summary.trim()) {
      setError("Please enter a decision summary.");
      return;
    }

    let decidedAtIso: string | null = null;
    if (decidedAtLocal) {
      const parsed = new Date(decidedAtLocal);
      if (Number.isNaN(parsed.getTime())) {
        setError("Decision date/time is invalid.");
        return;
      }
      decidedAtIso = parsed.toISOString();
    }

    setSubmitting(true);
    try {
      const data = await readJson(
        await apiClient.api.iv.meetings.decisions.$post({
          json: {
            summary: summary.trim(),
            rationale: rationale.trim() || null,
            decidedAt: decidedAtIso,
            sessionId: sessionId || null,
            taggedEntityIds,
            participantIds: participants.map((p) => p.id),
            visibility,
          },
        }),
        "Could not log decision.",
      );
      onCreated(data.decision);
      resetForm();
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not log decision.");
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
      <DialogTrigger render={<Button type="button" variant="primary" size="sm" />}>Log Decision</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Log Governance Decision</DialogTitle>
          <DialogDescription>
            Record a decision, rationale, participating members, and cross-tagged Funds or Ventures.
          </DialogDescription>
        </DialogHeader>

        <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${baseId}-summary`}>Decision Summary</Label>
            <Input
              id={`${baseId}-summary`}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="e.g. Approved Phase 1 allocation of $15,000 for Regenerative Seed Lab"
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${baseId}-rationale`}>Rationale &amp; Context</Label>
            <Textarea
              id={`${baseId}-rationale`}
              rows={3}
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              placeholder="Why this decision was made, open conditions, or next steps…"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${baseId}-decided`}>Decided at (optional)</Label>
              <Input
                id={`${baseId}-decided`}
                type="datetime-local"
                value={decidedAtLocal}
                onChange={(e) => setDecidedAtLocal(e.target.value)}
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
          </div>

          {sessions.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${baseId}-session`}>Linked Session (optional)</Label>
              <select
                id={`${baseId}-session`}
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <option value="">No linked session</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            <MemberTypeahead
              label="Participants"
              triggerLabel="Add decision participants…"
              selectedIds={participants.map((p) => p.id)}
              onSelect={(member) => {
                setParticipants((prev) => (prev.some((p) => p.id === member.id) ? prev : [...prev, member]));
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
                    onRemove={(id) => setParticipants((prev) => prev.filter((m) => m.id !== id))}
                  />
                ))}
              </div>
            ) : null}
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
              {submitting ? "Logging…" : "Save Decision"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
