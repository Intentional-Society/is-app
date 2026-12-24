"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { FormStatusLine } from "@/components/form-status-line";
import { HelperText } from "@/components/helper-text";
import { LocalTime } from "@/components/local-time";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { IVDecisionSummary } from "@/lib/iv/types";
import type { IVWidgetProps } from "@/lib/iv/widgets";
import { readJson } from "@/lib/read-json";
import { useFormStatus } from "@/lib/use-form-status";

export function DecisionLogWidget({ widget, context }: IVWidgetProps<"decision_log">) {
  const router = useRouter();
  const baseId = useId();
  const entity = context.entity;
  const canLogInline = Boolean(entity?.canEdit);

  const [showForm, setShowForm] = useState(false);
  const [summary, setSummary] = useState("");
  const [rationale, setRationale] = useState("");
  const { status, submitting, run } = useFormStatus();
  const [addedDecisions, setAddedDecisions] = useState<IVDecisionSummary[]>([]);

  const all = entity?.decisions ?? context.decisions ?? [];
  const merged = [...addedDecisions.filter((d) => !all.some((existing) => existing.id === d.id)), ...all];
  const maxItems = widget.config.maxItems ?? 5;
  const items = merged.slice(0, maxItems);

  const handleSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!entity) return;
    const saved = await run(async () => {
      if (!summary.trim()) throw new Error("Decision summary is required.");
      // The decision reaches the same audience as the space it is logged on.
      const { audience, entityIds } = entity.access;
      const res = await apiClient.api.iv.meetings.decisions.$post({
        json: {
          summary: summary.trim(),
          rationale: rationale.trim() || null,
          taggedEntityIds: [entity.id],
          access: audience === "custom" ? { audience: "program" } : { audience, entityIds },
        },
      });
      const { decision } = await readJson(res, "Could not log decision.");
      setAddedDecisions((prev) => [decision, ...prev]);
    });
    if (!saved) return;
    setSummary("");
    setRationale("");
    setShowForm(false);
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-3">
      {canLogInline ? (
        <div className="flex flex-col gap-2">
          {!showForm ? (
            <div className="flex justify-end">
              <Button type="button" variant="primary" size="sm" onClick={() => setShowForm(true)}>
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
                  maxLength={500}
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
              <FormStatusLine status={status} />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowForm(false)}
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
        <HelperText>No decisions logged yet.</HelperText>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((d) => (
            <Card as="li" tone="inset" key={d.id}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-medium text-foreground">{d.summary}</p>
                <HelperText as="span" size="xs">
                  <LocalTime iso={d.decidedAt} />
                </HelperText>
              </div>
              {d.rationale ? (
                <HelperText size="xs" className="mt-1">
                  {d.rationale}
                </HelperText>
              ) : null}
            </Card>
          ))}
        </ul>
      )}
    </div>
  );
}
