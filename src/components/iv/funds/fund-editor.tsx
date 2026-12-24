import { useState } from "react";

import { Field } from "@/components/field";
import { FormStatusLine } from "@/components/form-status-line";
import { AccessSelect } from "@/components/iv/access-select";
import type { Space } from "@/components/iv/use-space";
import { SpaceWidgetsEditor } from "@/components/iv/widget-list-editor";
import { MarkdownEditor } from "@/components/markdown-editor";
import { SectionHeading } from "@/components/section-heading";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { AccessAudience } from "@/lib/access";
import { IV_STAGE_LABELS } from "@/lib/iv/entities";
import { IV_ENTITY_STAGES } from "@/lib/iv/types";
import type { IVWidgetInstance } from "@/lib/iv/widgets";
import { useFormStatus } from "@/lib/use-form-status";

// Starts from the saved fund each time it mounts. The page holds the widget list,
// since the widgets below stay live while it is edited.
export function FundEditor({
  space: { entity, save },
  widgets,
  onWidgetsChange,
  onClose,
}: {
  space: Space;
  widgets: IVWidgetInstance[];
  onWidgetsChange: (widgets: IVWidgetInstance[]) => void;
  onClose: () => void;
}) {
  const { metadata } = entity;
  const [title, setTitle] = useState(entity.title);
  const [thesis, setThesis] = useState(entity.subtitleOrThesis ?? "");
  const [stage, setStage] = useState(entity.stage);
  const [audience, setAudience] = useState<AccessAudience | "custom">(entity.access.audience);
  const [bodyMarkdown, setBodyMarkdown] = useState(entity.bodyMarkdown);
  const [currency, setCurrency] = useState(metadata.currency ?? "USD");
  const [target, setTarget] = useState(String(metadata.totalCommitted ?? ""));
  const [applicationLink, setApplicationLink] = useState(metadata.applicationLink ?? "");
  const [applicationInstructions, setApplicationInstructions] = useState(metadata.applicationInstructions ?? "");
  const { status, submitting, run } = useFormStatus();

  const submit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const saved = await run(async () => {
      if (!title.trim()) throw new Error("Title cannot be empty.");
      const totalCommitted = target.trim() ? Number(target) : null;
      if (totalCommitted !== null && !(totalCommitted >= 0)) {
        throw new Error("Target / committed amount must be a non-negative number.");
      }
      await save({
        title: title.trim(),
        subtitleOrThesis: thesis.trim() || null,
        bodyMarkdown,
        stage,
        ...(audience === "custom" ? {} : { access: { audience } }),
        widgets,
        // The server merges metadata, so an emptied field is sent as null.
        metadata: {
          currency: currency.trim().toUpperCase() || "USD",
          totalCommitted,
          applicationLink: applicationLink.trim() || null,
          applicationInstructions: applicationInstructions.trim() || null,
        },
      });
    });
    if (saved) onClose();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5 rounded-xl border border-primary/40 bg-card p-6">
      <div className="flex items-center justify-between gap-2">
        <SectionHeading>Edit Fund & Layout</SectionHeading>
        <Button type="button" variant="ghost" size="sm" disabled={submitting} onClick={onClose}>
          Cancel
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Fund Name" htmlFor="fund-edit-title" className="sm:col-span-2">
          <Input id="fund-edit-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} />
        </Field>
        <Field label="Stage" htmlFor="fund-edit-stage">
          <Select id="fund-edit-stage" value={stage} onValueChange={setStage} className="w-full">
            {IV_ENTITY_STAGES.map((option) => (
              <option key={option} value={option}>
                {IV_STAGE_LABELS[option]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Visibility" htmlFor="fund-edit-visibility">
          <AccessSelect
            id="fund-edit-visibility"
            value={audience}
            onChange={setAudience}
            entitiesLabel="This fund's members"
          />
        </Field>
        <Field label="Target / Committed Amount" htmlFor="fund-edit-target">
          <Input
            id="fund-edit-target"
            type="number"
            min={0}
            step="any"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
        </Field>
        <Field label="Currency" htmlFor="fund-edit-currency">
          <Input
            id="fund-edit-currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            maxLength={6}
          />
        </Field>
        <Field label="Investment Thesis / Subtitle" htmlFor="fund-edit-thesis" className="sm:col-span-2">
          <Textarea id="fund-edit-thesis" rows={2} value={thesis} onChange={(e) => setThesis(e.target.value)} />
        </Field>
        <Field label="External Application Link" htmlFor="fund-edit-app-link" className="sm:col-span-2">
          <Input
            id="fund-edit-app-link"
            type="url"
            value={applicationLink}
            onChange={(e) => setApplicationLink(e.target.value)}
            placeholder="https://..."
          />
        </Field>
        <Field label="Application Instructions" htmlFor="fund-edit-app-instructions" className="sm:col-span-2">
          <Textarea
            id="fund-edit-app-instructions"
            rows={2}
            value={applicationInstructions}
            onChange={(e) => setApplicationInstructions(e.target.value)}
          />
        </Field>
      </div>

      <Field label="Fund Charter & Overview (Markdown)">
        <MarkdownEditor value={bodyMarkdown} onChange={setBodyMarkdown} ariaLabel="Fund Charter" variant="full" />
      </Field>

      <Card tone="inset" className="p-4">
        <SpaceWidgetsEditor surface="fund" widgets={widgets} onChange={onWidgetsChange} />
      </Card>

      <div className="flex items-center justify-end gap-3">
        <FormStatusLine status={status} />
        <Button type="submit" variant="secondary" disabled={submitting}>
          {submitting ? "Saving…" : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
