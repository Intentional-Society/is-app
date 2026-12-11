"use client";

import { ArrowDown, ArrowUp, ExternalLink, Pencil, Plus, Send, Trash2, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { CommentsThread } from "@/components/iv/comments-thread";
import { VentureVersionsDialog } from "@/components/iv/ventures/venture-versions-dialog";
import { WidgetRenderer } from "@/components/iv/widget-renderer";
import { Markdown } from "@/components/markdown";
import { MarkdownEditor } from "@/components/markdown-editor";
import { MemberTypeahead } from "@/components/member-typeahead";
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
  IV_AFFILIATIONS,
  IV_ENTITY_STAGES,
  IV_MEMBER_ROLES,
  IV_VISIBILITIES,
  type IVAffiliation,
  type IVEntityDetail,
  type IVEntityStage,
  type IVMemberRole,
  type IVVisibility,
} from "@/lib/iv/types";
import { IV_WIDGET_CATALOG, type IVWidgetInstance, type IVWidgetType } from "@/lib/iv/widgets";
import { readJson } from "@/lib/read-json";

export type AvailableFundOption = {
  id: string;
  slug: string;
  title: string;
  stage: IVEntityStage;
};

const VENTURE_WIDGET_OPTIONS = IV_WIDGET_CATALOG.filter((w) => w.surfaces.includes("venture"));

const STAGE_LABELS: Record<IVEntityStage, string> = {
  idea: "Idea",
  proposal: "Proposal (Seeking Funding)",
  active: "Active",
  closed: "Closed",
};

const AFFILIATION_LABELS: Record<IVAffiliation, string> = {
  internal_iv: "Internal IV",
  external_peripheral: "External / Peripheral",
};

const ROLE_LABELS: Record<IVMemberRole, string> = {
  owner: "Owner",
  co_host: "Co-Host",
  member: "Member",
  contributor: "Contributor",
};

const formatUsd = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);

const isHttpUrl = (value: string): boolean => /^https?:\/\/\S+$/i.test(value.trim());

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

export function VentureDetailClient({
  initialEntity,
  availableFunds,
}: {
  initialEntity: IVEntityDetail;
  availableFunds: AvailableFundOption[];
}) {
  const router = useRouter();
  const [entity, setEntity] = useState<IVEntityDetail>(initialEntity);
  const [inlineError, setInlineError] = useState<string | null>(null);

  // Edit Venture & Widgets dialog state
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState(initialEntity.title);
  const [editSubtitle, setEditSubtitle] = useState(initialEntity.subtitleOrThesis ?? "");
  const [editStage, setEditStage] = useState<IVEntityStage>(initialEntity.stage);
  const [editAffiliation, setEditAffiliation] = useState<IVAffiliation>(initialEntity.affiliation);
  const [editVisibility, setEditVisibility] = useState<IVVisibility>(initialEntity.visibility);
  const [editFundingGoal, setEditFundingGoal] = useState(
    initialEntity.metadata.fundingGoal != null ? String(initialEntity.metadata.fundingGoal) : "",
  );
  const [editRevenueGenerating, setEditRevenueGenerating] = useState(Boolean(initialEntity.metadata.revenueGenerating));
  const [editExternalLinks, setEditExternalLinks] = useState<LinkDraft[]>([]);
  const [editBodyMarkdown, setEditBodyMarkdown] = useState(initialEntity.bodyMarkdown);
  const [editWidgets, setEditWidgets] = useState<IVWidgetInstance[]>(initialEntity.widgets);
  const [widgetToAdd, setWidgetToAdd] = useState<IVWidgetType>("kanban_board");
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  // Team Roster dialog state
  const [teamOpen, setTeamOpen] = useState(false);
  const [selectedNewMember, setSelectedNewMember] = useState<MemberSummary | null>(null);
  const [newMemberRole, setNewMemberRole] = useState<IVMemberRole>("co_host");
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);

  // Propose to Fund dialog state
  const [proposeOpen, setProposeOpen] = useState(false);
  const [selectedFundId, setSelectedFundId] = useState(availableFunds[0]?.id ?? "");
  const [proposeAmount, setProposeAmount] = useState("");
  const [proposeNotes, setProposeNotes] = useState("");
  const [proposeSaving, setProposeSaving] = useState(false);
  const [proposeError, setProposeError] = useState<string | null>(null);

  async function refreshEntity() {
    const res = await readJson(
      await apiClient.api.iv.entities[":slug"].$get({ param: { slug: entity.slug } }),
      "iv/entities",
    );
    setEntity(res.entity);
    router.refresh();
  }

  function handleEditOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      setEditTitle(entity.title);
      setEditSubtitle(entity.subtitleOrThesis ?? "");
      setEditStage(entity.stage);
      setEditAffiliation(entity.affiliation);
      setEditVisibility(entity.visibility);
      setEditFundingGoal(entity.metadata.fundingGoal != null ? String(entity.metadata.fundingGoal) : "");
      setEditRevenueGenerating(Boolean(entity.metadata.revenueGenerating));
      setEditExternalLinks(
        (entity.metadata.externalLinks ?? []).map((l) => ({
          id: crypto.randomUUID(),
          label: l.label,
          url: l.url,
        })),
      );
      setEditBodyMarkdown(entity.bodyMarkdown);
      setEditWidgets(entity.widgets);
      setEditError(null);
    }
    setEditOpen(nextOpen);
  }

  async function handleSaveEdit() {
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle || trimmedTitle.length > 140) {
      setEditError("Title must be between 1 and 140 characters.");
      return;
    }

    let parsedGoal: number | null = null;
    if (editFundingGoal.trim() !== "") {
      const n = Number(editFundingGoal.trim());
      if (!Number.isFinite(n) || n < 0) {
        setEditError("Funding goal must be a valid non-negative number.");
        return;
      }
      parsedGoal = n;
    }

    const cleanedLinks: Array<{ label: string; url: string }> = [];
    for (const link of editExternalLinks) {
      const label = link.label.trim();
      const url = link.url.trim();
      if (!label && !url) continue;
      if (!label || !url || !isHttpUrl(url)) {
        setEditError("Each external link must have a label and an http(s):// URL.");
        return;
      }
      cleanedLinks.push({ label, url });
    }

    setEditError(null);
    setEditSaving(true);
    try {
      const res = await readJson(
        await apiClient.api.iv.entities[":slug"].$patch({
          param: { slug: entity.slug },
          json: {
            title: trimmedTitle,
            subtitleOrThesis: editSubtitle.trim() || null,
            bodyMarkdown: editBodyMarkdown,
            stage: editStage,
            affiliation: editAffiliation,
            visibility: editVisibility,
            widgets: editWidgets,
            metadata: {
              fundingGoal: parsedGoal,
              revenueGenerating: editRevenueGenerating,
              externalLinks: cleanedLinks,
            },
          },
        }),
        "iv/entities",
      );
      setEntity(res.entity);
      setEditOpen(false);
      router.refresh();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to save changes.");
    } finally {
      setEditSaving(false);
    }
  }

  async function handleUpdateWidgetConfig(widgetId: string, nextConfig: unknown) {
    setInlineError(null);
    const nextWidgets = entity.widgets.map((w) =>
      w.id === widgetId ? ({ ...w, config: nextConfig } as IVWidgetInstance) : w,
    );

    try {
      const res = await readJson(
        await apiClient.api.iv.entities[":slug"].$patch({
          param: { slug: entity.slug },
          json: { widgets: nextWidgets },
        }),
        "iv/entities",
      );
      setEntity(res.entity);
      router.refresh();
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Could not save widget update.");
    }
  }

  async function handleAddMember() {
    if (!selectedNewMember) return;
    setTeamError(null);
    setTeamBusy(true);
    try {
      await readJson(
        await apiClient.api.iv.entities[":slug"].members.$post({
          param: { slug: entity.slug },
          json: { profileId: selectedNewMember.id, role: newMemberRole },
        }),
        "iv/entities/members",
      );
      setSelectedNewMember(null);
      await refreshEntity();
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : "Failed to add team member.");
    } finally {
      setTeamBusy(false);
    }
  }

  async function handleChangeMemberRole(profileId: string, role: IVMemberRole) {
    setTeamError(null);
    setTeamBusy(true);
    try {
      await readJson(
        await apiClient.api.iv.entities[":slug"].members.$post({
          param: { slug: entity.slug },
          json: { profileId, role },
        }),
        "iv/entities/members",
      );
      await refreshEntity();
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : "Failed to update role.");
    } finally {
      setTeamBusy(false);
    }
  }

  async function handleRemoveMember(profileId: string) {
    setTeamError(null);
    setTeamBusy(true);
    try {
      await readJson(
        await apiClient.api.iv.entities[":slug"].members[":profileId"].$delete({
          param: { slug: entity.slug, profileId },
        }),
        "iv/entities/members",
        { last_owner: "A venture must keep at least one owner." },
      );
      await refreshEntity();
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : "Failed to remove team member.");
    } finally {
      setTeamBusy(false);
    }
  }

  async function handleProposeToFund() {
    if (!selectedFundId) {
      setProposeError("Please select a Fund.");
      return;
    }
    const cleanAmount = proposeAmount.trim();
    if (cleanAmount && !/^\d+(\.\d{1,2})?$/.test(cleanAmount)) {
      setProposeError("Requested amount must be a valid positive number (e.g. 15000).");
      return;
    }

    setProposeError(null);
    setProposeSaving(true);
    try {
      await readJson(
        await apiClient.api.iv.entities[":slug"].relations.$post({
          param: { slug: entity.slug },
          json: {
            targetEntityId: selectedFundId,
            relationType: "proposed_to",
            amount: cleanAmount || null,
            notes: proposeNotes.trim() || null,
          },
        }),
        "iv/entities/relations",
      );
      setProposeOpen(false);
      setProposeAmount("");
      setProposeNotes("");
      await refreshEntity();
    } catch (err) {
      setProposeError(err instanceof Error ? err.message : "Failed to submit proposal to Fund.");
    } finally {
      setProposeSaving(false);
    }
  }

  function moveEditWidget(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= editWidgets.length) return;
    const next = [...editWidgets];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setEditWidgets(next);
  }

  const approvedFunding = entity.approvedFunding ?? 0;
  const disbursedFunding = entity.disbursedFunding ?? 0;
  const fundingGoal = entity.metadata.fundingGoal ?? null;
  const externalLinks = (entity.metadata.externalLinks ?? []).filter((l) => isHttpUrl(l.url));
  const goalPct =
    fundingGoal && fundingGoal > 0 ? Math.min(100, Math.round((approvedFunding / fundingGoal) * 100)) : null;

  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-card p-6">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Link href="/iv/ventures" className="underline hover:text-foreground">
              ← All Ventures
            </Link>
            <span>·</span>
            <span className="rounded-full border border-border px-2 py-0.5 capitalize">
              {entity.stage === "proposal" ? "Seeking Funding" : entity.stage}
            </span>
            <span className="rounded-full border border-border px-2 py-0.5">
              {AFFILIATION_LABELS[entity.affiliation]}
            </span>
            <span className="rounded-full border border-border px-2 py-0.5">Visibility: {entity.visibility}</span>
            {entity.metadata.revenueGenerating ? (
              <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 font-medium text-primary">
                Revenue-generating
              </span>
            ) : null}
          </div>
          <h1 className="text-3xl font-bold">{entity.title}</h1>
          {entity.subtitleOrThesis ? (
            <p className="max-w-2xl text-base text-muted-foreground">{entity.subtitleOrThesis}</p>
          ) : null}
        </div>

        {entity.canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <Dialog open={editOpen} onOpenChange={handleEditOpenChange}>
              <DialogTrigger
                render={
                  <Button type="button" variant="secondary" size="sm">
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Venture & Widgets
                  </Button>
                }
              />
              <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
                <DialogHeader>
                  <DialogTitle>Edit Venture & Widgets</DialogTitle>
                  <DialogDescription>
                    Saving narrative or widget changes automatically creates a version snapshot.
                  </DialogDescription>
                </DialogHeader>

                <div className="flex flex-col gap-4 py-1">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                      <Label htmlFor="edit-venture-title">Name</Label>
                      <Input
                        id="edit-venture-title"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        maxLength={140}
                      />
                    </div>

                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                      <Label htmlFor="edit-venture-subtitle">Short Description</Label>
                      <Input
                        id="edit-venture-subtitle"
                        value={editSubtitle}
                        onChange={(e) => setEditSubtitle(e.target.value)}
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="edit-venture-stage">Stage</Label>
                      <select
                        id="edit-venture-stage"
                        value={editStage}
                        onChange={(e) => setEditStage(e.target.value as IVEntityStage)}
                        className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        {IV_ENTITY_STAGES.map((st) => (
                          <option key={st} value={st}>
                            {STAGE_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="edit-venture-affiliation">Affiliation</Label>
                      <select
                        id="edit-venture-affiliation"
                        value={editAffiliation}
                        onChange={(e) => setEditAffiliation(e.target.value as IVAffiliation)}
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
                      <Label htmlFor="edit-venture-visibility">Visibility</Label>
                      <select
                        id="edit-venture-visibility"
                        value={editVisibility}
                        onChange={(e) => setEditVisibility(e.target.value as IVVisibility)}
                        className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        {IV_VISIBILITIES.map((vis) => (
                          <option key={vis} value={vis}>
                            {vis}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="edit-venture-goal">Funding Goal (USD)</Label>
                      <Input
                        id="edit-venture-goal"
                        type="number"
                        min={0}
                        step="100"
                        value={editFundingGoal}
                        onChange={(e) => setEditFundingGoal(e.target.value)}
                        placeholder="Optional"
                      />
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      checked={editRevenueGenerating}
                      onChange={(e) => setEditRevenueGenerating(e.target.checked)}
                      className="h-4 w-4 rounded border-input accent-primary"
                    />
                    <span>Revenue-generating venture</span>
                  </label>

                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <Label>External Links</Label>
                      <Button
                        type="button"
                        variant="primary"
                        size="xs"
                        onClick={() =>
                          setEditExternalLinks((prev) => [...prev, { id: crypto.randomUUID(), label: "", url: "" }])
                        }
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Link
                      </Button>
                    </div>
                    {editExternalLinks.map((link) => (
                      <div key={link.id} className="flex items-center gap-2">
                        <Input
                          value={link.label}
                          onChange={(e) =>
                            setEditExternalLinks((prev) =>
                              prev.map((row) => (row.id === link.id ? { ...row, label: e.target.value } : row)),
                            )
                          }
                          placeholder="Label"
                          className="w-1/3 text-sm"
                        />
                        <Input
                          value={link.url}
                          onChange={(e) =>
                            setEditExternalLinks((prev) =>
                              prev.map((row) => (row.id === link.id ? { ...row, url: e.target.value } : row)),
                            )
                          }
                          placeholder="https://..."
                          className="flex-1 text-sm"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Remove external link"
                          onClick={() => setEditExternalLinks((prev) => prev.filter((row) => row.id !== link.id))}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label>Narrative / Details (Markdown)</Label>
                    <MarkdownEditor
                      value={editBodyMarkdown}
                      onChange={setEditBodyMarkdown}
                      ariaLabel="Venture narrative"
                      variant="full"
                    />
                  </div>

                  <div className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label>Workspace Widgets ({editWidgets.length})</Label>
                      <div className="flex items-center gap-2">
                        <select
                          value={widgetToAdd}
                          onChange={(e) => setWidgetToAdd(e.target.value as IVWidgetType)}
                          aria-label="Select widget type to add"
                          className="h-7 rounded-lg border border-input bg-background px-2 text-xs"
                        >
                          {VENTURE_WIDGET_OPTIONS.map((opt) => (
                            <option key={opt.type} value={opt.type}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <Button
                          type="button"
                          variant="primary"
                          size="xs"
                          onClick={() => setEditWidgets((prev) => [...prev, buildDefaultWidgetInstance(widgetToAdd)])}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add Widget
                        </Button>
                      </div>
                    </div>

                    {editWidgets.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No widgets configured.</p>
                    ) : (
                      <ul className="flex flex-col gap-2">
                        {editWidgets.map((widget, idx) => (
                          <li
                            key={widget.id}
                            className="flex flex-col gap-2 rounded-lg border border-border bg-card p-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-1 items-center gap-2">
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-mono text-muted-foreground">
                                  {widget.type}
                                </span>
                                <Input
                                  value={widget.title ?? ""}
                                  onChange={(e) =>
                                    setEditWidgets((prev) =>
                                      prev.map((w) => (w.id === widget.id ? { ...w, title: e.target.value } : w)),
                                    )
                                  }
                                  placeholder="Widget heading"
                                  aria-label={`Heading for ${widget.type}`}
                                  className="h-7 flex-1 text-xs"
                                />
                              </div>
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  disabled={idx === 0}
                                  aria-label="Move widget up"
                                  onClick={() => moveEditWidget(idx, -1)}
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  disabled={idx === editWidgets.length - 1}
                                  aria-label="Move widget down"
                                  onClick={() => moveEditWidget(idx, 1)}
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  aria-label="Remove widget"
                                  onClick={() => setEditWidgets((prev) => prev.filter((w) => w.id !== widget.id))}
                                >
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </div>
                            </div>

                            {widget.type === "markdown_callout" ? (
                              <Textarea
                                rows={2}
                                value={(widget as IVWidgetInstance<"markdown_callout">).config.body ?? ""}
                                onChange={(e) =>
                                  setEditWidgets((prev) =>
                                    prev.map((w) =>
                                      w.id === widget.id
                                        ? {
                                            ...w,
                                            config: {
                                              ...(w as IVWidgetInstance<"markdown_callout">).config,
                                              body: e.target.value,
                                            },
                                          }
                                        : w,
                                    ),
                                  )
                                }
                                placeholder="Callout Markdown body…"
                                className="text-xs"
                              />
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {editError ? <p className="text-sm text-destructive">{editError}</p> : null}

                <DialogFooter>
                  <Button type="button" variant="primary" disabled={editSaving} onClick={() => setEditOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="button" variant="secondary" disabled={editSaving} onClick={() => void handleSaveEdit()}>
                    {editSaving ? "Saving…" : "Save Changes"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Dialog open={teamOpen} onOpenChange={setTeamOpen}>
              <DialogTrigger
                render={
                  <Button type="button" variant="primary" size="sm">
                    <Users className="h-3.5 w-3.5" />
                    Team ({entity.members.length})
                  </Button>
                }
              />
              <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle>Manage Venture Team</DialogTitle>
                  <DialogDescription>
                    Owners and Co-Hosts can edit the venture workspace and propose to Funds.
                  </DialogDescription>
                </DialogHeader>

                <div className="flex flex-col gap-4 py-1">
                  <div className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3">
                    <MemberTypeahead
                      label="Add Team Member"
                      triggerLabel={selectedNewMember ? undefined : "Select an IS Web member…"}
                      selectedLabel={selectedNewMember?.displayName ?? null}
                      selectedIds={[]}
                      excludeIds={entity.members.map((m) => m.id)}
                      onSelect={(member) => setSelectedNewMember(member)}
                      disabled={teamBusy}
                    />
                    <div className="flex items-center gap-2">
                      <select
                        value={newMemberRole}
                        onChange={(e) => setNewMemberRole(e.target.value as IVMemberRole)}
                        aria-label="New member role"
                        disabled={teamBusy}
                        className="h-8 flex-1 rounded-lg border border-input bg-background px-2.5 text-sm"
                      >
                        {IV_MEMBER_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={!selectedNewMember || teamBusy}
                        onClick={() => void handleAddMember()}
                      >
                        Add Member
                      </Button>
                    </div>
                  </div>

                  <ul className="flex flex-col gap-2">
                    {entity.members.map((m) => (
                      <li
                        key={m.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-2.5 text-sm"
                      >
                        <Link href={`/members/${m.slug ?? m.id}`} className="font-medium hover:underline">
                          {m.displayName ?? "IS Member"}
                        </Link>
                        <div className="flex items-center gap-2">
                          <select
                            value={m.role}
                            disabled={teamBusy}
                            aria-label={`Role for ${m.displayName ?? "member"}`}
                            onChange={(e) => void handleChangeMemberRole(m.id, e.target.value as IVMemberRole)}
                            className="h-7 rounded-md border border-input bg-card px-2 text-xs"
                          >
                            {IV_MEMBER_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABELS[r]}
                              </option>
                            ))}
                          </select>
                          <Button
                            type="button"
                            variant="destructive"
                            size="xs"
                            disabled={teamBusy}
                            onClick={() => void handleRemoveMember(m.id)}
                          >
                            Remove
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>

                {teamError ? <p className="text-sm text-destructive">{teamError}</p> : null}

                <DialogFooter showCloseButton />
              </DialogContent>
            </Dialog>

            <Dialog open={proposeOpen} onOpenChange={setProposeOpen}>
              <DialogTrigger
                render={
                  <Button type="button" variant="primary" size="sm" disabled={availableFunds.length === 0}>
                    <Send className="h-3.5 w-3.5" />
                    Propose to Fund
                  </Button>
                }
              />
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Propose Venture to a Fund</DialogTitle>
                  <DialogDescription>
                    Submit a funding proposal relation from {entity.title} to an IV Fund.
                  </DialogDescription>
                </DialogHeader>

                <div className="flex flex-col gap-3 py-1">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="propose-fund-select">Target Fund</Label>
                    <select
                      id="propose-fund-select"
                      value={selectedFundId}
                      onChange={(e) => setSelectedFundId(e.target.value)}
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
                    >
                      {availableFunds.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.title} ({f.stage})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="propose-amount">Requested Amount (USD, optional)</Label>
                    <Input
                      id="propose-amount"
                      value={proposeAmount}
                      onChange={(e) => setProposeAmount(e.target.value)}
                      placeholder="e.g. 15000"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="propose-notes">Proposal Notes (optional)</Label>
                    <Textarea
                      id="propose-notes"
                      rows={3}
                      value={proposeNotes}
                      onChange={(e) => setProposeNotes(e.target.value)}
                      placeholder="Brief summary of requested support and milestones…"
                    />
                  </div>
                </div>

                {proposeError ? <p className="text-sm text-destructive">{proposeError}</p> : null}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={proposeSaving}
                    onClick={() => setProposeOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={proposeSaving || availableFunds.length === 0}
                    onClick={() => void handleProposeToFund()}
                  >
                    {proposeSaving ? "Submitting…" : "Submit Proposal"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <VentureVersionsDialog
              slug={entity.slug}
              onRestored={(restored) => {
                setEntity(restored);
                router.refresh();
              }}
            />
          </div>
        ) : null}
      </div>

      {inlineError ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
          {inlineError}
        </div>
      ) : null}

      <section aria-label="Funding and External Links" className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Approved Funding</p>
          <p className="mt-1 text-2xl font-semibold">{formatUsd(approvedFunding)}</p>
          {fundingGoal !== null ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              of {formatUsd(fundingGoal)} goal{goalPct !== null ? ` (${goalPct}%)` : ""}
            </p>
          ) : null}
          {goalPct !== null ? (
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary" style={{ width: `${goalPct}%` }} />
            </div>
          ) : null}
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Disbursed Funding</p>
          <p className="mt-1 text-2xl font-semibold">{formatUsd(disbursedFunding)}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Derived from IV treasury ledger</p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">External Links</p>
          {externalLinks.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">No external links added yet.</p>
          ) : (
            <ul className="mt-1.5 flex flex-wrap gap-2">
              {externalLinks.map((link) => (
                <li key={`${link.label}-${link.url}`}>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium hover:border-primary/40 hover:bg-accent"
                  >
                    <span>{link.label}</span>
                    <ExternalLink className="h-3 w-3 text-muted-foreground" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {entity.bodyMarkdown ? (
        <section className="rounded-xl border border-border bg-card p-6">
          <Markdown>{entity.bodyMarkdown}</Markdown>
        </section>
      ) : null}

      <WidgetRenderer
        widgets={entity.widgets}
        context={{ entity }}
        onUpdateWidgetConfig={entity.canEdit ? handleUpdateWidgetConfig : undefined}
      />

      <CommentsThread targetType="entity" targetId={entity.id} />
    </main>
  );
}
