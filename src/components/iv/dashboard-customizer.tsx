"use client";

import { ArrowDown, ArrowUp, RotateCcw, SlidersHorizontal, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { SectionHeading } from "@/components/section-heading";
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
import { apiClient } from "@/lib/api";
import { IV_ACTIVITY_SOURCE_LABELS, IV_ACTIVITY_SOURCES, type IVActivitySource } from "@/lib/iv/types";
import {
  createWidget,
  defaultWidgets,
  IV_WIDGET_CATALOG,
  type IVWidgetInstance,
  type IVWidgetType,
  widgetsFor,
} from "@/lib/iv/widgets";
import { readJson } from "@/lib/read-json";

import { normalizeActivitySources } from "./activity-item";

const DASHBOARD_CATALOG = widgetsFor("dashboard");
const CATALOG_BY_TYPE = new Map(IV_WIDGET_CATALOG.map((entry) => [entry.type, entry]));

export function DashboardCustomizer({ initialWidgets }: { initialWidgets: IVWidgetInstance[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<IVWidgetInstance[]>(initialWidgets);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      setDraft(initialWidgets);
      setError(null);
    }
  }

  function toggleCatalogWidget(type: IVWidgetType) {
    setDraft((prev) => {
      const hasType = prev.some((w) => w.type === type);
      if (hasType) {
        return prev.filter((w) => w.type !== type);
      }
      return [...prev, createWidget(type, "dashboard")];
    });
  }

  function moveWidget(index: number, delta: -1 | 1) {
    setDraft((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  }

  function removeWidgetAt(index: number) {
    setDraft((prev) => prev.filter((_, i) => i !== index));
  }

  function updateAtAGlanceFinancials(index: number, showFinancials: boolean) {
    setDraft((prev) =>
      prev.map((item, i) =>
        i === index && item.type === "at_a_glance" ? { ...item, config: { ...item.config, showFinancials } } : item,
      ),
    );
  }

  // The feed's config stores an explicit list once a member narrows it; all
  // ticked = no list, so sources added later reach them too.
  function toggleActivitySource(index: number, source: IVActivitySource) {
    setDraft((prev) =>
      prev.map((item, i) => {
        if (i !== index || item.type !== "activity_feed") return item;
        const current = normalizeActivitySources((item.config as { sources?: IVActivitySource[] }).sources);
        const next = current.includes(source) ? current.filter((s) => s !== source) : [...current, source];
        const ordered = IV_ACTIVITY_SOURCES.filter((s) => next.includes(s));
        return {
          ...item,
          config: ordered.length === IV_ACTIVITY_SOURCES.length ? {} : { sources: ordered },
        } as IVWidgetInstance;
      }),
    );
  }

  function selectAllActivitySources(index: number) {
    setDraft((prev) =>
      prev.map((item, i) =>
        i === index && item.type === "activity_feed" ? ({ ...item, config: {} } as IVWidgetInstance) : item,
      ),
    );
  }

  function updateCalloutBody(index: number, body: string) {
    setDraft((prev) =>
      prev.map((item, i) =>
        i === index && item.type === "markdown_callout" ? { ...item, config: { ...item.config, body } } : item,
      ),
    );
  }

  async function handleSave() {
    if (draft.length === 0) {
      setError("Keep at least one widget on your dashboard, or reset to defaults.");
      return;
    }
    const emptyFeed = draft.some(
      (w) => w.type === "activity_feed" && (w.config as { sources?: IVActivitySource[] }).sources?.length === 0,
    );
    if (emptyFeed) {
      setError("Tick at least one activity source, or remove the Activity Feed.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await readJson(
        await apiClient.api.iv.portal.dashboard.$patch({ json: { widgets: draft } }),
        "Couldn't save dashboard layout",
      );
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save dashboard layout");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button variant="primary" size="sm" />}>
        <SlidersHorizontal className="size-3.5" />
        Customize Dashboard
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Customize Dashboard</DialogTitle>
          <DialogDescription>
            Toggle which widgets appear on your personal IV dashboard and reorder them.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5 py-1">
          <div className="flex flex-col gap-2">
            <SectionHeading as="h3" variant="label" className="text-xs">
              Available Widgets
            </SectionHeading>
            <ul className="grid gap-2 sm:grid-cols-2">
              {DASHBOARD_CATALOG.map((entry) => {
                const enabled = draft.some((w) => w.type === entry.type);
                return (
                  <li key={entry.type}>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-background p-2.5 transition-colors hover:bg-muted/40">
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => toggleCatalogWidget(entry.type)}
                        className="mt-0.5 size-4 accent-primary"
                      />
                      <span className="flex flex-col gap-0.5">
                        <span className="text-sm font-medium leading-tight">{entry.label}</span>
                        <HelperText as="span" size="xs">
                          {entry.description}
                        </HelperText>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <SectionHeading as="h3" variant="label" className="text-xs">
                Active Order ({draft.length})
              </SectionHeading>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  setDraft(defaultWidgets("dashboard"));
                  setError(null);
                }}
              >
                <RotateCcw className="size-3" />
                Reset defaults
              </Button>
            </div>

            {draft.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                No widgets selected. Check one above or reset defaults.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {draft.map((widget, index) => {
                  const catalog = CATALOG_BY_TYPE.get(widget.type);
                  return (
                    <li
                      key={widget.id}
                      className="flex flex-col gap-2 rounded-lg border border-border bg-background p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {widget.title ?? catalog?.label ?? widget.type}
                          </p>
                          <HelperText size="xs">{catalog?.label ?? widget.type}</HelperText>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            disabled={index === 0}
                            aria-label={`Move ${widget.title ?? widget.type} up`}
                            onClick={() => moveWidget(index, -1)}
                          >
                            <ArrowUp />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            disabled={index === draft.length - 1}
                            aria-label={`Move ${widget.title ?? widget.type} down`}
                            onClick={() => moveWidget(index, 1)}
                          >
                            <ArrowDown />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Remove ${widget.title ?? widget.type}`}
                            onClick={() => removeWidgetAt(index)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </div>

                      {widget.type === "at_a_glance" ? (
                        <label className="flex cursor-pointer items-center gap-2 border-t border-border pt-2 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={(widget.config as { showFinancials?: boolean }).showFinancials ?? true}
                            onChange={(e) => updateAtAGlanceFinancials(index, e.target.checked)}
                            className="size-3.5 accent-primary"
                          />
                          Show capital committed &amp; disbursed metrics
                        </label>
                      ) : null}

                      {widget.type === "activity_feed" ? (
                        <fieldset className="border-t border-border pt-2">
                          {/* The legend must be the fieldset's first child to name the group. */}
                          <legend className="float-left pt-2 text-xs font-medium text-muted-foreground">
                            Show activity from
                          </legend>
                          <div className="flex justify-end">
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => selectAllActivitySources(index)}
                            >
                              Select all
                            </Button>
                          </div>
                          <ul className="clear-both mt-1.5 grid gap-1 sm:grid-cols-2">
                            {IV_ACTIVITY_SOURCES.map((source) => {
                              const chosen = (widget.config as { sources?: IVActivitySource[] }).sources;
                              const checked = chosen === undefined || chosen.includes(source);
                              return (
                                <li key={source}>
                                  <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleActivitySource(index, source)}
                                      className="size-3.5 accent-primary"
                                    />
                                    {IV_ACTIVITY_SOURCE_LABELS[source]}
                                  </label>
                                </li>
                              );
                            })}
                          </ul>
                        </fieldset>
                      ) : null}

                      {widget.type === "markdown_callout" ? (
                        <textarea
                          rows={2}
                          value={(widget.config as { body?: string }).body ?? ""}
                          onChange={(e) => updateCalloutBody(index, e.target.value)}
                          placeholder="Callout Markdown notes..."
                          className="w-full rounded-md border border-input bg-card px-2 py-1.5 text-xs outline-none focus:border-ring"
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <ErrorText>{error}</ErrorText>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" variant="secondary" onClick={handleSave} disabled={saving}>
            {saving ? "Saving…" : "Save Dashboard"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
