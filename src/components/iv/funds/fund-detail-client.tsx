"use client";

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { AccessSelect, accessLabel } from "@/components/iv/access-select";
import { CommentsThread } from "@/components/iv/comments-thread";
import { createDefaultFundWidget, STAGE_LABELS } from "@/components/iv/funds/create-fund-wizard";
import { FundProposalsPanel } from "@/components/iv/funds/fund-proposals-panel";
import { FundVersionsDialog } from "@/components/iv/funds/fund-versions-dialog";
import { WidgetRenderer } from "@/components/iv/widget-renderer";
import { Markdown } from "@/components/markdown";
import { MarkdownEditor } from "@/components/markdown-editor";
import { MemberTypeahead } from "@/components/member-typeahead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { AccessAudience } from "@/lib/access";
import { apiClient } from "@/lib/api";
import {
  IV_ENTITY_STAGES,
  IV_MEMBER_ROLES,
  type IVEntityDetail,
  type IVEntityStage,
  type IVEntitySummary,
  type IVFundMetadata,
  type IVMemberRole,
  type IVViewerContext,
} from "@/lib/iv/types";
import { IV_WIDGET_CATALOG, type IVWidgetInstance, type IVWidgetType } from "@/lib/iv/widgets";
import { memberHref } from "@/lib/member-href";
import { readJson } from "@/lib/read-json";

const FUND_CATALOG = IV_WIDGET_CATALOG.filter((entry) => entry.surfaces.includes("fund"));
const SELECT_CLASS =
  "h-8 w-full rounded-lg border border-input bg-background px-2.5 py-1 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function FundDetailClient({
  initialEntity,
  ventures,
  viewer,
}: {
  initialEntity: IVEntityDetail;
  ventures: IVEntitySummary[];
  viewer: Pick<IVViewerContext, "tier" | "isParticipant" | "isIVAdmin">;
}) {
  const router = useRouter();
  const [entity, setEntity] = useState<IVEntityDetail>(initialEntity);
  const [isEditing, setIsEditing] = useState(false);

  // Edit form state
  const [draftTitle, setDraftTitle] = useState(entity.title);
  const [draftThesis, setDraftThesis] = useState(entity.subtitleOrThesis ?? "");
  const [draftStage, setDraftStage] = useState<IVEntityStage>(entity.stage);
  const [draftVisibility, setDraftVisibility] = useState<AccessAudience | "custom">(entity.access.audience);
  const [draftBody, setDraftBody] = useState(entity.bodyMarkdown);
  const [draftWidgets, setDraftWidgets] = useState<IVWidgetInstance[]>(entity.widgets);
  const [draftCurrency, setDraftCurrency] = useState(entity.metadata.currency ?? "USD");
  const [draftTargetAmount, setDraftTargetAmount] = useState(
    typeof entity.metadata.totalCommitted === "number" ? String(entity.metadata.totalCommitted) : "",
  );
  const [draftAppLink, setDraftAppLink] = useState(entity.metadata.applicationLink ?? "");
  const [draftAppInstructions, setDraftAppInstructions] = useState(entity.metadata.applicationInstructions ?? "");
  const [widgetToAdd, setWidgetToAdd] = useState<IVWidgetType>(FUND_CATALOG[0]?.type ?? "markdown_callout");
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Member management state
  const [newMemberRole, setNewMemberRole] = useState<IVMemberRole>("co_host");
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);

  const syncDraftsFromEntity = (next: IVEntityDetail) => {
    setDraftTitle(next.title);
    setDraftThesis(next.subtitleOrThesis ?? "");
    setDraftStage(next.stage);
    setDraftVisibility(next.access.audience);
    setDraftBody(next.bodyMarkdown);
    setDraftWidgets(next.widgets);
    setDraftCurrency(next.metadata.currency ?? "USD");
    setDraftTargetAmount(typeof next.metadata.totalCommitted === "number" ? String(next.metadata.totalCommitted) : "");
    setDraftAppLink(next.metadata.applicationLink ?? "");
    setDraftAppInstructions(next.metadata.applicationInstructions ?? "");
  };

  const refreshEntity = async () => {
    const res = await readJson(
      await apiClient.api.iv.entities[":slug"].$get({ param: { slug: entity.slug } }),
      "iv/entity",
    );
    setEntity(res.entity);
    if (!isEditing) {
      syncDraftsFromEntity(res.entity);
    }
    router.refresh();
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = draftTitle.trim();
    if (!cleanTitle) {
      setEditError("Title cannot be empty.");
      return;
    }

    const parsedCommitted = draftTargetAmount.trim() ? Number(draftTargetAmount) : null;
    if (parsedCommitted !== null && (!Number.isFinite(parsedCommitted) || parsedCommitted < 0)) {
      setEditError("Target / committed amount must be a non-negative number.");
      return;
    }

    const metadata: IVFundMetadata = {
      currency: draftCurrency.trim().toUpperCase() || "USD",
      // Null clears it: the server merges metadata, so a missing key keeps the old one.
      totalCommitted: parsedCommitted,
      applicationLink: draftAppLink.trim() || null,
      applicationInstructions: draftAppInstructions.trim() || null,
    };

    setSaving(true);
    setEditError(null);
    try {
      const res = await readJson(
        await apiClient.api.iv.entities[":slug"].$patch({
          param: { slug: entity.slug },
          json: {
            title: cleanTitle,
            subtitleOrThesis: draftThesis.trim() || null,
            bodyMarkdown: draftBody,
            stage: draftStage,
            ...(draftVisibility === "custom" ? {} : { access: { audience: draftVisibility } }),
            widgets: draftWidgets,
            metadata,
          },
        }),
        "Failed to save fund updates",
      );
      setEntity(res.entity);
      syncDraftsFromEntity(res.entity);
      setIsEditing(false);
      router.refresh();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Could not save changes");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateWidgetConfig = async (widgetId: string, nextConfig: unknown) => {
    const updatedWidgets = entity.widgets.map((w) =>
      w.id === widgetId ? ({ ...w, config: nextConfig } as IVWidgetInstance) : w,
    );
    const res = await readJson(
      await apiClient.api.iv.entities[":slug"].$patch({
        param: { slug: entity.slug },
        json: { widgets: updatedWidgets },
      }),
      "Failed to update widget",
    );
    setEntity(res.entity);
    // The editor may hold unsaved layout changes, so only this config moves over.
    setDraftWidgets((prev) =>
      prev.map((w) => (w.id === widgetId ? ({ ...w, config: nextConfig } as IVWidgetInstance) : w)),
    );
    router.refresh();
  };

  const handleAddWidget = () => {
    const entry = FUND_CATALOG.find((item) => item.type === widgetToAdd);
    if (!entry) return;
    const suffix = Math.random().toString(36).slice(2, 7);
    setDraftWidgets((prev) => [...prev, createDefaultFundWidget(entry, suffix)]);
  };

  const handleMoveWidget = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= draftWidgets.length) return;
    setDraftWidgets((prev) => {
      const next = [...prev];
      const current = next[index];
      next[index] = next[targetIndex];
      next[targetIndex] = current;
      return next;
    });
  };

  const handleRemoveWidget = (id: string) => {
    setDraftWidgets((prev) => prev.filter((w) => w.id !== id));
  };

  const handleUpsertMember = async (profileId: string, role: IVMemberRole) => {
    setMemberBusy(true);
    setMemberError(null);
    try {
      await readJson(
        await apiClient.api.iv.entities[":slug"].members.$post({
          param: { slug: entity.slug },
          json: { profileId, role },
        }),
        "Failed to update member",
      );
      await refreshEntity();
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : "Could not update member");
    } finally {
      setMemberBusy(false);
    }
  };

  const handleRemoveMember = async (profileId: string) => {
    setMemberBusy(true);
    setMemberError(null);
    try {
      await readJson(
        await apiClient.api.iv.entities[":slug"].members[":profileId"].$delete({
          param: { slug: entity.slug, profileId },
        }),
        "Failed to remove member",
        { last_owner: "Cannot remove the last owner of this Fund." },
      );
      await refreshEntity();
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : "Could not remove member");
    } finally {
      setMemberBusy(false);
    }
  };

  const ownerCount = entity.members.filter((m) => m.role === "owner").length;
  const safeAppLink = isSafeHttpUrl(entity.metadata.applicationLink) ? entity.metadata.applicationLink : null;

  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-card p-6">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Link href="/iv/funds" className="underline hover:text-foreground">
              ← All Funds
            </Link>
            <span>·</span>
            <span className="capitalize">Stage: {STAGE_LABELS[entity.stage] ?? entity.stage}</span>
            <span>·</span>
            <span>{accessLabel(entity.access, "This fund's members")}</span>
          </div>
          <h1 className="text-3xl font-bold">{entity.title}</h1>
          {entity.subtitleOrThesis ? (
            <p className="max-w-2xl text-base text-muted-foreground">{entity.subtitleOrThesis}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <FundVersionsDialog
            slug={entity.slug}
            canEdit={entity.canEdit}
            onRestored={(restored) => {
              setEntity(restored);
              syncDraftsFromEntity(restored);
              setIsEditing(false);
              router.refresh();
            }}
          />
          {entity.canEdit ? (
            <Button
              type="button"
              variant={isEditing ? "secondary" : "primary"}
              size="sm"
              onClick={() => {
                if (!isEditing) syncDraftsFromEntity(entity);
                setEditError(null);
                setIsEditing((prev) => !prev);
              }}
            >
              <Pencil className="h-4 w-4" />
              {isEditing ? "Close Editor" : "Edit Fund & Layout"}
            </Button>
          ) : null}
        </div>
      </div>

      {entity.metadata.applicationInstructions || safeAppLink ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-sm font-semibold text-card-foreground">How to Apply</h2>
            {entity.metadata.applicationInstructions ? (
              <p className="max-w-2xl whitespace-pre-wrap text-sm text-muted-foreground">
                {entity.metadata.applicationInstructions}
              </p>
            ) : null}
          </div>
          {safeAppLink ? (
            <a
              href={safeAppLink}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/80"
            >
              External Application →
            </a>
          ) : null}
        </section>
      ) : null}

      {entity.canEdit && isEditing ? (
        <form
          onSubmit={(e) => void handleSaveEdit(e)}
          className="flex flex-col gap-5 rounded-xl border border-primary/40 bg-card p-6"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Edit Fund & Layout</h2>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => {
                syncDraftsFromEntity(entity);
                setIsEditing(false);
              }}
            >
              Cancel
            </Button>
          </div>

          {editError ? (
            <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {editError}
            </p>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="fund-edit-title">Fund Name</Label>
              <Input
                id="fund-edit-title"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                maxLength={140}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fund-edit-stage">Stage</Label>
              <select
                id="fund-edit-stage"
                value={draftStage}
                onChange={(e) => setDraftStage(e.target.value as IVEntityStage)}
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
              <Label htmlFor="fund-edit-visibility">Visibility</Label>
              <AccessSelect
                id="fund-edit-visibility"
                value={draftVisibility}
                onChange={setDraftVisibility}
                entitiesLabel="This fund's members"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fund-edit-target">Target / Committed Amount</Label>
              <Input
                id="fund-edit-target"
                type="number"
                min={0}
                step="any"
                value={draftTargetAmount}
                onChange={(e) => setDraftTargetAmount(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fund-edit-currency">Currency</Label>
              <Input
                id="fund-edit-currency"
                value={draftCurrency}
                onChange={(e) => setDraftCurrency(e.target.value.toUpperCase())}
                maxLength={6}
              />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="fund-edit-thesis">Investment Thesis / Subtitle</Label>
              <Textarea
                id="fund-edit-thesis"
                rows={2}
                value={draftThesis}
                onChange={(e) => setDraftThesis(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="fund-edit-app-link">External Application Link</Label>
              <Input
                id="fund-edit-app-link"
                type="url"
                value={draftAppLink}
                onChange={(e) => setDraftAppLink(e.target.value)}
                placeholder="https://..."
              />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="fund-edit-app-instructions">Application Instructions</Label>
              <Textarea
                id="fund-edit-app-instructions"
                rows={2}
                value={draftAppInstructions}
                onChange={(e) => setDraftAppInstructions(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Fund Charter & Overview (Markdown)</Label>
            <MarkdownEditor value={draftBody} onChange={setDraftBody} ariaLabel="Fund Charter" variant="full" />
          </div>

          <div className="flex flex-col gap-3 rounded-lg border border-border bg-background p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Widget Manager</h3>
                <p className="text-xs text-muted-foreground">Reorder, rename, add, or remove workspace widgets.</p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Choose widget to add"
                  value={widgetToAdd}
                  onChange={(e) => setWidgetToAdd(e.target.value as IVWidgetType)}
                  className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs text-foreground"
                >
                  {FUND_CATALOG.map((entry) => (
                    <option key={entry.type} value={entry.type}>
                      {entry.label}
                    </option>
                  ))}
                </select>
                <Button type="button" variant="primary" size="sm" onClick={handleAddWidget}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Widget
                </Button>
              </div>
            </div>

            {draftWidgets.length === 0 ? (
              <p className="text-xs text-muted-foreground">No widgets configured yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {draftWidgets.map((w, idx) => (
                  <li
                    key={w.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-2.5"
                  >
                    <div className="flex flex-1 items-center gap-2">
                      <Input
                        aria-label={`Title for ${w.type}`}
                        value={w.title ?? ""}
                        onChange={(e) => {
                          const nextTitle = e.target.value;
                          setDraftWidgets((prev) =>
                            prev.map((item) => (item.id === w.id ? { ...item, title: nextTitle } : item)),
                          );
                        }}
                        placeholder={w.type}
                        className="h-7 max-w-xs text-sm"
                      />
                      <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                        {w.type}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Move widget up"
                        disabled={idx === 0}
                        onClick={() => handleMoveWidget(idx, -1)}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Move widget down"
                        disabled={idx === draftWidgets.length - 1}
                        onClick={() => handleMoveWidget(idx, 1)}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="icon-xs"
                        aria-label="Remove widget"
                        onClick={() => handleRemoveWidget(w.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="submit" variant="secondary" disabled={saving}>
              {saving ? "Saving…" : "Save Changes"}
            </Button>
          </div>
        </form>
      ) : null}

      {entity.bodyMarkdown ? (
        <section className="rounded-xl border border-border bg-card p-6">
          <Markdown>{entity.bodyMarkdown}</Markdown>
        </section>
      ) : null}

      <WidgetRenderer
        widgets={entity.widgets}
        context={{ entity }}
        isEditing={isEditing}
        onUpdateWidgetConfig={entity.canEdit ? handleUpdateWidgetConfig : undefined}
      />

      <FundProposalsPanel fund={entity} ventures={ventures} viewer={viewer} onRefresh={refreshEntity} />

      {entity.canEdit ? (
        <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
          <div>
            <h3 className="text-base font-semibold text-card-foreground">Manage Fund Stewards & Members</h3>
            <p className="text-xs text-muted-foreground">
              Owners and co-hosts can edit the Fund charter, layout, and approve Venture proposals.
            </p>
          </div>

          {memberError ? (
            <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {memberError}
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-[180px_1fr] sm:items-end">
            <div className="flex flex-col gap-2">
              <Label htmlFor="fund-new-member-role">Role</Label>
              <select
                id="fund-new-member-role"
                value={newMemberRole}
                onChange={(e) => setNewMemberRole(e.target.value as IVMemberRole)}
                className={SELECT_CLASS}
              >
                {IV_MEMBER_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </div>

            <MemberTypeahead
              label="Add Member / Co-Host"
              triggerLabel="Search IS members to add…"
              selectedIds={entity.members.map((m) => m.id)}
              disabled={memberBusy}
              onSelect={(member) => void handleUpsertMember(member.id, newMemberRole)}
            />
          </div>

          <ul className="flex flex-col gap-2">
            {entity.members.map((m) => {
              const isLastOwner = m.role === "owner" && ownerCount <= 1;
              return (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <Link href={memberHref(m)} className="text-sm font-medium hover:underline">
                      {m.displayName ?? "IS Member"}
                    </Link>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Role for ${m.displayName ?? m.id}`}
                      value={m.role}
                      disabled={memberBusy || isLastOwner}
                      onChange={(e) => void handleUpsertMember(m.id, e.target.value as IVMemberRole)}
                      className="h-7 rounded-md border border-input bg-background px-2 text-xs capitalize text-foreground"
                    >
                      {IV_MEMBER_ROLES.map((role) => (
                        <option key={role} value={role}>
                          {role.replaceAll("_", " ")}
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={memberBusy || isLastOwner}
                      onClick={() => void handleRemoveMember(m.id)}
                    >
                      Remove
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <CommentsThread targetType="entity" targetId={entity.id} />
    </main>
  );
}
