"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { MarkdownEditor } from "@/components/markdown-editor";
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
import { apiClient } from "@/lib/api";
import type { MemberSummary } from "@/lib/api-types";
import {
  IV_AFFILIATIONS,
  IV_ENTITY_STAGES,
  IV_VISIBILITIES,
  type IVAffiliation,
  type IVEntityStage,
  type IVVisibility,
} from "@/lib/iv/types";
import { IV_WIDGET_CATALOG, type IVWidgetInstance, type IVWidgetType } from "@/lib/iv/widgets";
import { readJson } from "@/lib/read-json";

const VENTURE_WIDGET_OPTIONS = IV_WIDGET_CATALOG.filter((w) => w.surfaces.includes("venture"));

const DEFAULT_SELECTED_WIDGETS: readonly IVWidgetType[] = [
  "members_roster",
  "kanban_board",
  "linked_projects",
  "decision_log",
];

const STAGE_LABELS: Record<IVEntityStage, string> = {
  idea: "Idea",
  proposal: "Proposal (Seeking Funding)",
  active: "Active",
  closed: "Closed",
};

const AFFILIATION_LABELS: Record<IVAffiliation, string> = {
  internal_iv: "Internal IV Venture",
  external_peripheral: "External / Peripheral Project",
};

const VISIBILITY_LABELS: Record<IVVisibility, string> = {
  private: "Private (Owners & Co-Hosts)",
  members_only: "Venture Members Only",
  iv_internal: "IV Internal (All IV Participants)",
  is_web_public: "IS Web Public (All IS Members)",
  public: "Public (Anyone on the Web)",
};

function buildDefaultWidgetInstance(type: IVWidgetType): IVWidgetInstance {
  const id = `${type}-${crypto.randomUUID().slice(0, 8)}`;
  const catalogEntry = IV_WIDGET_CATALOG.find((w) => w.type === type);
  const title = catalogEntry?.label;

  switch (type) {
    case "members_roster":
      return { id, type, title: "Team & Contributors", config: { showRoles: true } };
    case "kanban_board":
      return {
        id,
        type,
        title: "Status Board",
        config: {
          columns: [
            { id: "todo", title: "To Do", items: [] },
            { id: "in-progress", title: "In Progress", items: [] },
            { id: "done", title: "Done", items: [] },
          ],
        },
      };
    case "linked_projects":
      return { id, type, title: "Funding & Links", config: { filterRelation: "all" } };
    case "decision_log":
      return { id, type, title, config: { maxItems: 5 } };
    case "meetings_list":
      return { id, type, title, config: { maxItems: 5 } };
    case "offers_needs_stub":
      return { id, type, title, config: { heading: "Offers & Needs" } };
    case "markdown_callout":
      return { id, type, title, config: { body: "Add status notes or key links.", tone: "neutral" } };
    case "network_mini_map":
      return { id, type, title, config: { maxNodes: 15 } };
    case "at_a_glance":
      return { id, type, title, config: { showFinancials: true } };
    case "financial_summary":
      return { id, type, title, config: { showBreakdownBars: true } };
    case "activity_feed":
      return { id, type, title, config: {} };
  }
}

type LinkDraft = { id: string; label: string; url: string };

export function CreateVentureWizard({ currentUserId }: { currentUserId?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [title, setTitle] = useState("");
  const [affiliation, setAffiliation] = useState<IVAffiliation>("internal_iv");
  const [stage, setStage] = useState<IVEntityStage>("idea");
  const [visibility, setVisibility] = useState<IVVisibility>("iv_internal");
  const [subtitleOrThesis, setSubtitleOrThesis] = useState("");

  const [fundingGoalInput, setFundingGoalInput] = useState("");
  const [revenueGenerating, setRevenueGenerating] = useState(false);
  const [externalLinks, setExternalLinks] = useState<LinkDraft[]>([]);
  const [coHosts, setCoHosts] = useState<MemberSummary[]>([]);

  const [selectedWidgetTypes, setSelectedWidgetTypes] = useState<IVWidgetType[]>([...DEFAULT_SELECTED_WIDGETS]);
  const [bodyMarkdown, setBodyMarkdown] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function resetForm() {
    setStep(1);
    setTitle("");
    setAffiliation("internal_iv");
    setStage("idea");
    setVisibility("iv_internal");
    setSubtitleOrThesis("");
    setFundingGoalInput("");
    setRevenueGenerating(false);
    setExternalLinks([]);
    setCoHosts([]);
    setSelectedWidgetTypes([...DEFAULT_SELECTED_WIDGETS]);
    setBodyMarkdown("");
    setError(null);
  }

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen) setError(null);
  }

  function goToStep2() {
    const trimmed = title.trim();
    if (!trimmed) {
      setError("Please enter a Venture or Project name.");
      return;
    }
    if (trimmed.length > 140) {
      setError("Name must be 140 characters or fewer.");
      return;
    }
    setError(null);
    setStep(2);
  }

  function goToStep3() {
    if (fundingGoalInput.trim() !== "") {
      const parsed = Number(fundingGoalInput.trim());
      if (!Number.isFinite(parsed) || parsed < 0) {
        setError("Funding goal must be a valid non-negative number.");
        return;
      }
    }

    for (const link of externalLinks) {
      const hasLabel = link.label.trim().length > 0;
      const hasUrl = link.url.trim().length > 0;
      if (hasLabel !== hasUrl) {
        setError("Each external link needs both a label and a URL (or remove empty rows).");
        return;
      }
      if (hasUrl && !/^https?:\/\/\S+$/i.test(link.url.trim())) {
        setError("External link URLs must start with http:// or https://.");
        return;
      }
    }

    setError(null);
    setStep(3);
  }

  function toggleWidget(type: IVWidgetType) {
    setSelectedWidgetTypes((prev) => (prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]));
  }

  function addLinkRow() {
    setExternalLinks((prev) => [...prev, { id: crypto.randomUUID(), label: "", url: "" }]);
  }

  function updateLinkRow(id: string, field: "label" | "url", value: string) {
    setExternalLinks((prev) => prev.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
  }

  function removeLinkRow(id: string) {
    setExternalLinks((prev) => prev.filter((row) => row.id !== id));
  }

  async function handleSubmit() {
    setError(null);
    setSubmitting(true);

    try {
      const trimmedGoal = fundingGoalInput.trim();
      const fundingGoal = trimmedGoal !== "" ? Number(trimmedGoal) : null;
      const cleanedLinks = externalLinks
        .map((l) => ({ label: l.label.trim(), url: l.url.trim() }))
        .filter((l) => l.label.length > 0 && l.url.length > 0);

      const widgets = selectedWidgetTypes.map(buildDefaultWidgetInstance);

      const { entity } = await readJson(
        await apiClient.api.iv.ventures.$post({
          json: {
            title: title.trim(),
            subtitleOrThesis: subtitleOrThesis.trim() || null,
            bodyMarkdown,
            stage,
            affiliation,
            visibility,
            coHostIds: coHosts.map((m) => m.id),
            widgets,
            metadata: {
              fundingGoal,
              revenueGenerating,
              externalLinks: cleanedLinks,
            },
          },
        }),
        "iv/ventures",
      );

      setOpen(false);
      resetForm();
      router.push(`/iv/ventures/${entity.slug}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create venture.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button variant="secondary">+ Create Venture / Project</Button>} />
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create Venture or Project</DialogTitle>
          <DialogDescription>
            Step {step} of 3 ·{" "}
            {step === 1 ? "Basics & Classification" : step === 2 ? "Funding, Links & Co-Hosts" : "Widgets & Narrative"}
          </DialogDescription>
        </DialogHeader>

        {step === 1 ? (
          <div className="flex flex-col gap-4 py-1">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="wizard-venture-title">Venture / Project Name</Label>
              <Input
                id="wizard-venture-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Commons Governance Toolkit"
                maxLength={140}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="wizard-venture-affiliation">Affiliation</Label>
                <select
                  id="wizard-venture-affiliation"
                  value={affiliation}
                  onChange={(e) => setAffiliation(e.target.value as IVAffiliation)}
                  className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {IV_AFFILIATIONS.map((aff) => (
                    <option key={aff} value={aff}>
                      {AFFILIATION_LABELS[aff]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="wizard-venture-stage">Stage</Label>
                <select
                  id="wizard-venture-stage"
                  value={stage}
                  onChange={(e) => setStage(e.target.value as IVEntityStage)}
                  className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {IV_ENTITY_STAGES.map((st) => (
                    <option key={st} value={st}>
                      {STAGE_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="wizard-venture-visibility">Visibility</Label>
              <select
                id="wizard-venture-visibility"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as IVVisibility)}
                className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {IV_VISIBILITIES.map((vis) => (
                  <option key={vis} value={vis}>
                    {VISIBILITY_LABELS[vis]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="wizard-venture-subtitle">Short Description</Label>
              <Input
                id="wizard-venture-subtitle"
                value={subtitleOrThesis}
                onChange={(e) => setSubtitleOrThesis(e.target.value)}
                placeholder="One-sentence thesis, goal, or problem statement"
              />
            </div>
          </div>
        ) : step === 2 ? (
          <div className="flex flex-col gap-4 py-1">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="wizard-funding-goal">Funding Goal (USD, optional)</Label>
                <Input
                  id="wizard-funding-goal"
                  type="number"
                  min={0}
                  step="100"
                  value={fundingGoalInput}
                  onChange={(e) => setFundingGoalInput(e.target.value)}
                  placeholder="e.g. 25000"
                />
              </div>

              <div className="flex items-end pb-1.5">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={revenueGenerating}
                    onChange={(e) => setRevenueGenerating(e.target.checked)}
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                  <span>Revenue-generating venture</span>
                </label>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <Label>External Links</Label>
                <Button type="button" variant="primary" size="xs" onClick={addLinkRow}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Link
                </Button>
              </div>
              {externalLinks.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No external links added yet (website, pitch deck, repo).
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {externalLinks.map((link) => (
                    <div key={link.id} className="flex items-center gap-2">
                      <Input
                        value={link.label}
                        onChange={(e) => updateLinkRow(link.id, "label", e.target.value)}
                        placeholder="Label (e.g. Deck)"
                        aria-label="External link label"
                        className="w-1/3 text-sm"
                      />
                      <Input
                        value={link.url}
                        onChange={(e) => updateLinkRow(link.id, "url", e.target.value)}
                        placeholder="https://..."
                        aria-label="External link URL"
                        className="flex-1 text-sm"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Remove external link"
                        onClick={() => removeLinkRow(link.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <MemberTypeahead
                label="Co-Hosts (optional)"
                triggerLabel="Add a co-host from IS Web…"
                selectedIds={coHosts.map((m) => m.id)}
                excludeIds={currentUserId ? [currentUserId] : undefined}
                onSelect={(member) => setCoHosts((prev) => [...prev, member])}
              />
              {coHosts.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {coHosts.map((member) => (
                    <MemberChip
                      key={member.id}
                      member={member}
                      onRemove={(id) => setCoHosts((prev) => prev.filter((m) => m.id !== id))}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4 py-1">
            <div className="flex flex-col gap-2">
              <Label>Initial Workspace Widgets</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {VENTURE_WIDGET_OPTIONS.map((widget) => {
                  const checked = selectedWidgetTypes.includes(widget.type);
                  return (
                    <label
                      key={widget.type}
                      className="flex cursor-pointer items-start gap-2 rounded-lg border border-border bg-background p-2.5 text-sm hover:bg-accent/40"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleWidget(widget.type)}
                        className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
                      />
                      <span className="flex flex-col gap-0.5">
                        <span className="font-medium leading-tight">{widget.label}</span>
                        <span className="text-xs text-muted-foreground">{widget.description}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Initial Narrative / Plan (Markdown)</Label>
              <MarkdownEditor
                value={bodyMarkdown}
                onChange={setBodyMarkdown}
                ariaLabel="Initial Venture narrative"
                variant="full"
                placeholder="Describe the venture scope, milestones, and how IV members can collaborate…"
              />
            </div>
          </div>
        )}

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        <DialogFooter>
          {step > 1 ? (
            <Button
              type="button"
              variant="primary"
              disabled={submitting}
              onClick={() => {
                setError(null);
                setStep((s) => (s === 3 ? 2 : 1));
              }}
            >
              Back
            </Button>
          ) : null}

          {step === 1 ? (
            <Button type="button" variant="secondary" onClick={goToStep2}>
              Next
            </Button>
          ) : step === 2 ? (
            <Button type="button" variant="secondary" onClick={goToStep3}>
              Next
            </Button>
          ) : (
            <Button type="button" variant="secondary" disabled={submitting} onClick={() => void handleSubmit()}>
              {submitting ? "Creating…" : "Create Venture"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
