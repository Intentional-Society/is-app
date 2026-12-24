"use client";

import { RotateCcw, SlidersHorizontal } from "lucide-react";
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
import { createWidget, defaultWidgets, type IVWidgetInstance, type IVWidgetType, widgetsFor } from "@/lib/iv/widgets";
import { readJson } from "@/lib/read-json";

import { WidgetListEditor } from "./widget-list-editor";

const DASHBOARD_CATALOG = widgetsFor("dashboard");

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
              <WidgetListEditor
                widgets={draft}
                onChange={setDraft}
                renameable={false}
                settings={(widget, setConfig) => <DashboardWidgetSettings widget={widget} setConfig={setConfig} />}
              />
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

function DashboardWidgetSettings({
  widget,
  setConfig,
}: {
  widget: IVWidgetInstance;
  setConfig: (config: unknown) => void;
}) {
  if (widget.type === "at_a_glance") {
    const { config } = widget as IVWidgetInstance<"at_a_glance">;
    return (
      <label className="flex cursor-pointer items-center gap-2 border-t border-border pt-2 text-xs text-muted-foreground">
        <input
          type="checkbox"
          checked={config.showFinancials ?? true}
          onChange={(e) => setConfig({ ...config, showFinancials: e.target.checked })}
          className="size-3.5 accent-primary"
        />
        Show capital committed &amp; disbursed metrics
      </label>
    );
  }
  if (widget.type === "activity_feed") {
    const { config } = widget as IVWidgetInstance<"activity_feed">;
    return <ActivitySources chosen={config.sources} onChange={(sources) => setConfig(sources ? { sources } : {})} />;
  }
  return null;
}

// `chosen` undefined means every source, including any added later.
function ActivitySources({
  chosen,
  onChange,
}: {
  chosen?: IVActivitySource[];
  onChange: (chosen?: IVActivitySource[]) => void;
}) {
  const current: readonly IVActivitySource[] = chosen ?? IV_ACTIVITY_SOURCES;
  const toggle = (source: IVActivitySource) => {
    const next = IV_ACTIVITY_SOURCES.filter((s) => (s === source ? !current.includes(s) : current.includes(s)));
    onChange(next.length === IV_ACTIVITY_SOURCES.length ? undefined : next);
  };
  return (
    <fieldset className="border-t border-border pt-2">
      {/* The legend must be the fieldset's first child to name the group. */}
      <legend className="float-left pt-2 text-xs font-medium text-muted-foreground">Show activity from</legend>
      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="xs" onClick={() => onChange(undefined)}>
          Select all
        </Button>
      </div>
      <ul className="clear-both mt-1.5 grid gap-1 sm:grid-cols-2">
        {IV_ACTIVITY_SOURCES.map((source) => (
          <li key={source}>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={current.includes(source)}
                onChange={() => toggle(source)}
                className="size-3.5 accent-primary"
              />
              {IV_ACTIVITY_SOURCE_LABELS[source]}
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
