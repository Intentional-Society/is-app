import { Pencil } from "lucide-react";
import { useState } from "react";

import { Field } from "@/components/field";
import { FormStatusLine } from "@/components/form-status-line";
import { AccessSelect } from "@/components/iv/access-select";
import type { Space } from "@/components/iv/use-space";
import { SpaceWidgetsEditor } from "@/components/iv/widget-list-editor";
import { MarkdownEditor } from "@/components/markdown-editor";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { AccessAudience } from "@/lib/access";
import { AFFILIATION_LABELS, VENTURE_STAGE_LABELS } from "@/lib/iv/entities";
import { IV_AFFILIATIONS, IV_ENTITY_STAGES } from "@/lib/iv/types";
import { useFormStatus } from "@/lib/use-form-status";

import { ExternalLinksEditor, linkDraft, linksFrom } from "./external-links-editor";

export function VentureEditorDialog({ space }: { space: Space }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="secondary" size="sm" />}>
        <Pencil className="h-3.5 w-3.5" />
        Edit Venture & Widgets
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Edit Venture & Widgets</DialogTitle>
          <DialogDescription>
            Saving narrative or widget changes automatically creates a version snapshot.
          </DialogDescription>
        </DialogHeader>
        {/* Mounted with the dialog, so each opening starts from the saved venture. */}
        <VentureEditor space={space} onSaved={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function VentureEditor({ space: { entity, save }, onSaved }: { space: Space; onSaved: () => void }) {
  const { metadata } = entity;
  const [title, setTitle] = useState(entity.title);
  const [subtitle, setSubtitle] = useState(entity.subtitleOrThesis ?? "");
  const [stage, setStage] = useState(entity.stage);
  const [affiliation, setAffiliation] = useState(entity.affiliation);
  const [audience, setAudience] = useState<AccessAudience | "custom">(entity.access.audience);
  const [fundingGoal, setFundingGoal] = useState(String(metadata.fundingGoal ?? ""));
  const [revenueGenerating, setRevenueGenerating] = useState(Boolean(metadata.revenueGenerating));
  const [links, setLinks] = useState(() => (metadata.externalLinks ?? []).map(linkDraft));
  const [bodyMarkdown, setBodyMarkdown] = useState(entity.bodyMarkdown);
  const [widgets, setWidgets] = useState(entity.widgets);
  const { status, submitting, run } = useFormStatus();

  const submit = async () => {
    const saved = await run(async () => {
      if (!title.trim()) throw new Error("Title must be between 1 and 140 characters.");
      const goal = fundingGoal.trim() ? Number(fundingGoal) : null;
      if (goal !== null && !(goal >= 0)) throw new Error("Funding goal must be a valid non-negative number.");
      await save({
        title: title.trim(),
        subtitleOrThesis: subtitle.trim() || null,
        bodyMarkdown,
        stage,
        affiliation,
        ...(audience === "custom" ? {} : { access: { audience } }),
        widgets,
        metadata: { fundingGoal: goal, revenueGenerating, externalLinks: linksFrom(links) },
      });
    });
    if (saved) onSaved();
  };

  return (
    <>
      <div className="flex flex-col gap-4 py-1">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" htmlFor="edit-venture-title" className="sm:col-span-2">
            <Input id="edit-venture-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} />
          </Field>
          <Field label="Short Description" htmlFor="edit-venture-subtitle" className="sm:col-span-2">
            <Input id="edit-venture-subtitle" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} />
          </Field>
          <Field label="Stage" htmlFor="edit-venture-stage">
            <Select id="edit-venture-stage" value={stage} onValueChange={setStage} className="w-full">
              {IV_ENTITY_STAGES.map((option) => (
                <option key={option} value={option}>
                  {VENTURE_STAGE_LABELS[option]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Affiliation" htmlFor="edit-venture-affiliation">
            <Select id="edit-venture-affiliation" value={affiliation} onValueChange={setAffiliation} className="w-full">
              {IV_AFFILIATIONS.map((option) => (
                <option key={option} value={option}>
                  {AFFILIATION_LABELS[option]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Visibility" htmlFor="edit-venture-visibility">
            <AccessSelect
              id="edit-venture-visibility"
              value={audience}
              onChange={setAudience}
              entitiesLabel="This venture's members"
            />
          </Field>
          <Field label="Funding Goal (USD)" htmlFor="edit-venture-goal">
            <Input
              id="edit-venture-goal"
              type="number"
              min={0}
              step="100"
              value={fundingGoal}
              onChange={(e) => setFundingGoal(e.target.value)}
              placeholder="Optional"
            />
          </Field>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={revenueGenerating}
            onChange={(e) => setRevenueGenerating(e.target.checked)}
            className="h-4 w-4 rounded border-input accent-primary"
          />
          <span>Revenue-generating venture</span>
        </label>

        <ExternalLinksEditor links={links} onChange={setLinks} />

        <Field label="Narrative / Details (Markdown)">
          <MarkdownEditor
            value={bodyMarkdown}
            onChange={setBodyMarkdown}
            ariaLabel="Venture narrative"
            variant="full"
          />
        </Field>

        <Card tone="inset">
          <SpaceWidgetsEditor surface="venture" widgets={widgets} onChange={setWidgets} />
        </Card>
      </div>

      <FormStatusLine status={status} />

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="primary" disabled={submitting} />}>Cancel</DialogClose>
        <Button type="button" variant="secondary" disabled={submitting} onClick={() => void submit()}>
          {submitting ? "Saving…" : "Save Changes"}
        </Button>
      </DialogFooter>
    </>
  );
}
