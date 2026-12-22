"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { LocalTime } from "@/components/local-time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { IVDecisionSummary } from "@/lib/iv/types";
import type { IVWidgetProps } from "@/lib/iv/widgets";
import { readJson } from "@/lib/read-json";

export function DecisionLogWidget({ widget, context }: IVWidgetProps<"decision_log">) {
  const router = useRouter();
  const baseId = useId();
  const entity = context.entity;
  const canLogInline = Boolean(entity?.canEdit);

  const [showForm, setShowForm] = useState(false);
  const [summary, setSummary] = useState("");
  const [rationale, setRationale] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addedDecisions, setAddedDecisions] = useState<IVDecisionSummary[]>([]);

  const all = entity?.decisions ?? context.decisions ?? [];
  const merged = [...addedDecisions.filter((d) => !all.some((existing) => existing.id === d.id)), ...all];
  const maxItems = widget.config.maxItems ?? 5;
  const items = merged.slice(0, maxItems);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!entity) return;
    setError(null);

    if (!summary.trim()) {
      setError("Decision summary is required.");
      return;
    }

    // The decision reaches the same audience as the space it is logged on.
    const { audience, entityIds } = entity.access;
    const access = audience === "custom" ? { audience: "program" as const } : { audience, entityIds };

    setSubmitting(true);
    try {
      const data = await readJson(
        await apiClient.api.iv.meetings.decisions.$post({
          json: {
            summary: summary.trim(),
            rationale: rationale.trim() || null,
            taggedEntityIds: [entity.id],
            access,
          },
        }),
        "Could not log decision.",
      );
      setAddedDecisions((prev) => [data.decision, ...prev]);
      setSummary("");
      setRationale("");
      setShowForm(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not log decision.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {canLogInline ? (
        <div className="flex flex-col gap-2">
          {!showForm ? (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => {
                  setShowForm(true);
                  setError(null);
                }}
              >
                Log Decision
              </Button>
            </div>
          ) : (
            <form
              className="flex flex-col gap-2.5 rounded-lg border border-border bg-background p-3"
              onSubmit={handleSubmit}
            >
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${baseId}-summary`} className="text-xs">
                  Decision Summary
                </Label>
                <Input
                  id={`${baseId}-summary`}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="What was decided?"
                  required
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${baseId}-rationale`} className="text-xs">
                  Rationale (optional)
                </Label>
                <Textarea
                  id={`${baseId}-rationale`}
                  rows={2}
                  value={rationale}
                  onChange={(e) => setRationale(e.target.value)}
                  placeholder="Context or follow-up notes…"
                />
              </div>
              {error ? <p className="text-xs text-destructive">{error}</p> : null}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setShowForm(false);
                    setError(null);
                  }}
                  disabled={submitting}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="secondary" size="sm" disabled={submitting}>
                  {submitting ? "Saving…" : "Save Decision"}
                </Button>
              </div>
            </form>
          )}
        </div>
      ) : null}

      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No decisions logged yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((d) => (
            <li key={d.id} className="rounded-lg border border-border bg-background p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-medium text-foreground">{d.summary}</p>
                <span className="text-xs text-muted-foreground">
                  <LocalTime iso={d.decidedAt} />
                </span>
              </div>
              {d.rationale ? <p className="mt-1 text-xs text-muted-foreground">{d.rationale}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
