"use client";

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
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { MemberSummary } from "@/lib/api-types";
import {
  IV_ENTITY_STAGES,
  IV_VISIBILITIES,
  type IVEntityStage,
  type IVFundMetadata,
  type IVVisibility,
} from "@/lib/iv/types";
import {
  IV_WIDGET_CATALOG,
  type IVWidgetCatalogEntry,
  type IVWidgetInstance,
  type IVWidgetType,
} from "@/lib/iv/widgets";
import { readJson } from "@/lib/read-json";
import { cn } from "@/lib/utils";

const DEFAULT_FUND_WIDGET_TYPES: readonly IVWidgetType[] = [
  "financial_summary",
  "linked_projects",
  "members_roster",
  "decision_log",
];

export const STAGE_LABELS: Record<IVEntityStage, string> = {
  idea: "Idea",
  proposal: "Proposal",
  active: "Active",
  closed: "Closed",
};

export const VISIBILITY_LABELS: Record<IVVisibility, string> = {
  private: "Private (members only)",
  members_only: "Fund members only",
  iv_internal: "IV participants",
  is_web_public: "All IS Web members",
  public: "Public (world-readable)",
};

export function createDefaultFundWidget(entry: IVWidgetCatalogEntry, uniqueSuffix?: string): IVWidgetInstance {
  const id = uniqueSuffix ? `fund-${entry.type}-${uniqueSuffix}` : `fund-${entry.type}`;
  switch (entry.type) {
    case "financial_summary":
      return { id, type: "financial_summary", title: "Fund Balance", config: { showBreakdownBars: true } };
    case "linked_projects":
      return { id, type: "linked_projects", title: "Funded & Proposed Ventures", config: { filterRelation: "all" } };
    case "members_roster":
      return { id, type: "members_roster", title: "Fund Stewards & Members", config: { showRoles: true } };
    case "decision_log":
      return { id, type: "decision_log", title: "Decision Log", config: { maxItems: 5 } };
    case "kanban_board":
      return {
        id,
        type: "kanban_board",
        title: "Status Board",
        config: {
          columns: [
            { id: "todo", title: "To Do", items: [] },
            { id: "in-progress", title: "In Progress", items: [] },
            { id: "done", title: "Done", items: [] },
          ],
        },
      };
    case "meetings_list":
      return { id, type: "meetings_list", title: "Meetings & Sessions", config: { maxItems: 5 } };
    case "markdown_callout":
      return { id, type: "markdown_callout", title: "Notes / Callout", config: { body: "", tone: "neutral" } };
    case "network_mini_map":
      return { id, type: "network_mini_map", title: "Network Mini-Map", config: { maxNodes: 20 } };
    case "at_a_glance":
      return { id, type: "at_a_glance", title: entry.label, config: { showFinancials: true } };
    case "offers_needs_stub":
      return { id, type: "offers_needs_stub", title: entry.label, config: {} };
    case "activity_feed":
      return { id, type: "activity_feed", title: entry.label, config: {} };
  }
}

const FUND_CATALOG = IV_WIDGET_CATALOG.filter((entry) => entry.surfaces.includes("fund"));

const SELECT_CLASS =
  "h-8 w-full rounded-lg border border-input bg-background px-2.5 py-1 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

export function CreateFundWizard() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1
  const [title, setTitle] = useState("");
  const [stage, setStage] = useState<IVEntityStage>("proposal");
  const [visibility, setVisibility] = useState<IVVisibility>("iv_internal");
  const [subtitleOrThesis, setSubtitleOrThesis] = useState("");

  // Step 2
  const [targetAmount, setTargetAmount] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [applicationLink, setApplicationLink] = useState("");
  const [applicationInstructions, setApplicationInstructions] = useState("");
  const [coHosts, setCoHosts] = useState<MemberSummary[]>([]);

  // Step 3
  const [selectedWidgets, setSelectedWidgets] = useState<IVWidgetType[]>([...DEFAULT_FUND_WIDGET_TYPES]);
  const [bodyMarkdown, setBodyMarkdown] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetWizard = () => {
    setStep(1);
    setTitle("");
    setStage("proposal");
    setVisibility("iv_internal");
    setSubtitleOrThesis("");
    setTargetAmount("");
    setCurrency("USD");
    setApplicationLink("");
    setApplicationInstructions("");
    setCoHosts([]);
    setSelectedWidgets([...DEFAULT_FUND_WIDGET_TYPES]);
    setBodyMarkdown("");
    setError(null);
  };

  const toggleWidget = (type: IVWidgetType) => {
    setSelectedWidgets((prev) => (prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]));
  };

  const handleSubmit = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError("Please enter a Fund name.");
      setStep(1);
      return;
    }

    const parsedAmount = targetAmount.trim() ? Number(targetAmount) : undefined;
    if (parsedAmount !== undefined && (!Number.isFinite(parsedAmount) || parsedAmount < 0)) {
      setError("Target / committed amount must be a non-negative number.");
      setStep(2);
      return;
    }

    const widgets = FUND_CATALOG.filter((entry) => selectedWidgets.includes(entry.type)).map((entry) =>
      createDefaultFundWidget(entry),
    );

    const metadata: IVFundMetadata = {
      currency: currency.trim().toUpperCase() || "USD",
      ...(parsedAmount !== undefined ? { totalCommitted: parsedAmount } : {}),
      applicationLink: applicationLink.trim() || null,
      applicationInstructions: applicationInstructions.trim() || null,
    };

    setSubmitting(true);
    setError(null);
    try {
      const data = await readJson(
        await apiClient.api.iv.funds.$post({
          json: {
            title: cleanTitle,
            subtitleOrThesis: subtitleOrThesis.trim() || null,
            bodyMarkdown,
            stage,
            visibility,
            coHostIds: coHosts.map((m) => m.id),
            widgets,
            metadata,
          },
        }),
        "Failed to create fund",
      );
      setOpen(false);
      resetWizard();
      router.push(`/iv/funds/${data.entity.slug}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create fund");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setError(null);
      }}
    >
      <DialogTrigger render={<Button variant="secondary" />}>Create New Fund</DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create New Fund</DialogTitle>
          <DialogDescription>
            Step {step} of 3 ·{" "}
            {step === 1
              ? "Identity & Investment Thesis"
              : step === 2
                ? "Capital Target, Application & Co-Hosts"
                : "Workspace Widgets & Charter"}
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2" aria-hidden="true">
          {([1, 2, 3] as const).map((s) => (
            <div
              key={s}
              className={cn("h-1.5 flex-1 rounded-full transition-colors", s <= step ? "bg-primary" : "bg-muted")}
            />
          ))}
        </div>

        {error ? (
          <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fund-wizard-title">Fund Name</Label>
              <Input
                id="fund-wizard-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={140}
                placeholder="e.g., Commons Seed Fund"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fund-wizard-stage">Stage</Label>
                <select
                  id="fund-wizard-stage"
                  value={stage}
                  onChange={(e) => setStage(e.target.value as IVEntityStage)}
                  className={SELECT_CLASS}
                >
                  {IV_ENTITY_STAGES.map((s) => (
                    <option key={s} value={s}>
                      {STAGE_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fund-wizard-visibility">Visibility</Label>
                <select
                  id="fund-wizard-visibility"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as IVVisibility)}
                  className={SELECT_CLASS}
                >
                  {IV_VISIBILITIES.map((v) => (
                    <option key={v} value={v}>
                      {VISIBILITY_LABELS[v]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fund-wizard-thesis">Investment Thesis / Subtitle</Label>
              <Textarea
                id="fund-wizard-thesis"
                rows={3}
                value={subtitleOrThesis}
                onChange={(e) => setSubtitleOrThesis(e.target.value)}
                placeholder="What kinds of ventures, experiments, or commons does this Fund support?"
              />
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fund-wizard-committed">Target / Committed Amount</Label>
                <Input
                  id="fund-wizard-committed"
                  type="number"
                  min={0}
                  step="any"
                  value={targetAmount}
                  onChange={(e) => setTargetAmount(e.target.value)}
                  placeholder="e.g., 50000"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fund-wizard-currency">Currency</Label>
                <Input
                  id="fund-wizard-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                  maxLength={6}
                  placeholder="USD"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fund-wizard-app-link">External Application Link (optional)</Label>
              <Input
                id="fund-wizard-app-link"
                type="url"
                value={applicationLink}
                onChange={(e) => setApplicationLink(e.target.value)}
                placeholder="https://..."
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fund-wizard-app-instructions">Application Instructions (optional)</Label>
              <Textarea
                id="fund-wizard-app-instructions"
                rows={3}
                value={applicationInstructions}
                onChange={(e) => setApplicationInstructions(e.target.value)}
                placeholder="Explain how Ventures should apply or what criteria stewards evaluate."
              />
            </div>

            <div className="flex flex-col gap-2">
              <MemberTypeahead
                label="Co-Hosts (optional)"
                triggerLabel="Add a co-host…"
                selectedIds={coHosts.map((m) => m.id)}
                onSelect={(m) => setCoHosts((prev) => [...prev, m])}
              />
              {coHosts.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {coHosts.map((m) => (
                    <MemberChip
                      key={m.id}
                      member={m}
                      onRemove={(id) => setCoHosts((prev) => prev.filter((item) => item.id !== id))}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label>Initial Workspace Widgets</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {FUND_CATALOG.map((entry) => {
                  const checked = selectedWidgets.includes(entry.type);
                  return (
                    <label
                      key={entry.type}
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition-colors",
                        checked ? "border-primary/50 bg-accent/50" : "border-border bg-background hover:bg-muted/40",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={checked}
                        onChange={() => toggleWidget(entry.type)}
                      />
                      <span className="flex flex-col gap-0.5">
                        <span className="text-xs font-semibold text-foreground">{entry.label}</span>
                        <span className="text-xs text-muted-foreground">{entry.description}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Initial Fund Charter / Notes (Markdown)</Label>
              <MarkdownEditor
                value={bodyMarkdown}
                onChange={setBodyMarkdown}
                ariaLabel="Fund Charter"
                variant="full"
                placeholder="Outline the fund's purpose, governance, and decision cadence..."
              />
            </div>
          </div>
        ) : null}

        <DialogFooter className="sm:justify-between">
          <div className="flex gap-2">
            {step > 1 ? (
              <Button
                type="button"
                variant="primary"
                disabled={submitting}
                onClick={() => setStep((prev) => (prev === 3 ? 2 : 1))}
              >
                Back
              </Button>
            ) : null}
          </div>

          <div className="flex gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => {
                setOpen(false);
                resetWizard();
              }}
            >
              Cancel
            </Button>
            {step < 3 ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  if (step === 1 && !title.trim()) {
                    setError("Please enter a Fund name before continuing.");
                    return;
                  }
                  setError(null);
                  setStep((prev) => (prev === 1 ? 2 : 3));
                }}
              >
                Next
              </Button>
            ) : (
              <Button type="button" variant="secondary" disabled={submitting} onClick={() => void handleSubmit()}>
                {submitting ? "Creating Fund…" : "Create Fund"}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
