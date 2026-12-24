"use client";

import Link from "next/link";
import { useState } from "react";

import { HelperText } from "@/components/helper-text";
import { Select } from "@/components/ui/select";
import { ivEntityHref } from "@/lib/iv/entities";
import type { IVRelationType } from "@/lib/iv/types";
import type { IVWidgetProps } from "@/lib/iv/widgets";
import { cn } from "@/lib/utils";

const RELATION_FILTER_OPTIONS: Array<{ value: "all" | IVRelationType; label: string }> = [
  { value: "all", label: "All" },
  { value: "funded_by", label: "Funded" },
  { value: "proposed_to", label: "Proposals" },
  { value: "partners_with", label: "Partners" },
  { value: "sub_project_of", label: "Sub-projects" },
];

const CONFIG_FILTER_OPTIONS: Array<{ value: "all" | "funded_by" | "proposed_to"; label: string }> = [
  { value: "all", label: "All relations" },
  { value: "funded_by", label: "Funded only" },
  { value: "proposed_to", label: "Proposals only" },
];

export function EntityCardsWidget({ widget, context, isEditing, onUpdateConfig }: IVWidgetProps<"linked_projects">) {
  const configuredFilter = widget.config.filterRelation ?? "all";
  const [activeFilter, setActiveFilter] = useState<"all" | IVRelationType>(configuredFilter);
  const [prevConfigFilter, setPrevConfigFilter] = useState(configuredFilter);

  if (configuredFilter !== prevConfigFilter) {
    setPrevConfigFilter(configuredFilter);
    setActiveFilter(configuredFilter);
  }

  if (context.entity) {
    const relations = context.entity.relations ?? [];
    const currency = context.entity.financials?.currency ?? context.entity.metadata.currency ?? "USD";
    const filteredRelations =
      activeFilter === "all" ? relations : relations.filter((r) => r.relationType === activeFilter);

    const presentTypes = new Set(relations.map((r) => r.relationType));
    const filterButtons = RELATION_FILTER_OPTIONS.filter(
      (opt) => opt.value === "all" || opt.value === activeFilter || presentTypes.has(opt.value),
    );

    return (
      <div className="flex flex-col gap-3">
        {(relations.length > 0 || (isEditing && onUpdateConfig)) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {relations.length > 0 ? (
              <fieldset className="m-0 flex flex-wrap gap-1.5 border-0 p-0" aria-label="Filter linked entities">
                {filterButtons.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setActiveFilter(opt.value)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
                      activeFilter === opt.value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </fieldset>
            ) : (
              <span />
            )}

            {isEditing && onUpdateConfig ? (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <label htmlFor={`default-filter-${widget.id}`}>Default filter:</label>
                <Select
                  id={`default-filter-${widget.id}`}
                  value={configuredFilter}
                  onValueChange={(next) => {
                    setActiveFilter(next);
                    void onUpdateConfig({ ...widget.config, filterRelation: next });
                  }}
                  className="px-2 text-xs"
                >
                  {CONFIG_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
          </div>
        )}

        {filteredRelations.length === 0 ? (
          <HelperText>
            {relations.length === 0
              ? "No linked Funds or Ventures recorded yet."
              : "No linked entities match this filter."}
          </HelperText>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {filteredRelations.map((rel) => (
              <li key={rel.id}>
                <Link
                  href={ivEntityHref(rel.otherEntity)}
                  className="flex flex-col gap-1 rounded-lg border border-border bg-background p-3 transition-colors hover:bg-accent"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">{rel.otherEntity.title}</span>
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs capitalize text-muted-foreground">
                      {rel.relationType.replaceAll("_", " ")}
                    </span>
                  </div>
                  <HelperText size="xs">
                    Stage: {rel.otherEntity.stage} · Status: {rel.status}
                    {rel.amount ? ` · ${currency} ${Number(rel.amount).toLocaleString()}` : ""}
                  </HelperText>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const entities = context.entities ?? [];
  if (entities.length === 0) {
    return <HelperText>No Funds or Ventures yet.</HelperText>;
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {entities.map((e) => (
        <li key={e.id}>
          <Link
            href={ivEntityHref(e)}
            className="flex flex-col gap-1 rounded-lg border border-border bg-background p-3 transition-colors hover:bg-accent"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">{e.title}</span>
              <span className="rounded-full border border-border px-2 py-0.5 text-xs uppercase text-muted-foreground">
                {e.entityType}
              </span>
            </div>
            {e.subtitleOrThesis ? (
              <HelperText size="xs" className="line-clamp-2">
                {e.subtitleOrThesis}
              </HelperText>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
