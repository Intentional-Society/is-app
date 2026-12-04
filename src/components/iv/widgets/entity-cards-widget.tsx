"use client";

import Link from "next/link";
import { useState } from "react";

import type { IVEntityType, IVRelationType } from "@/lib/iv/types";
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

function EntityLink({
  entityType,
  slug,
  className,
  children,
}: {
  entityType: IVEntityType;
  slug: string;
  className?: string;
  children: React.ReactNode;
}) {
  if (entityType === "fund") {
    return (
      <Link href={`/iv/funds/${slug}`} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <Link href={`/iv/ventures/${slug}`} className={className}>
      {children}
    </Link>
  );
}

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
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span>Default filter:</span>
                <select
                  value={configuredFilter}
                  onChange={(e) => {
                    const next = e.target.value as "all" | "funded_by" | "proposed_to";
                    setActiveFilter(next);
                    void onUpdateConfig({ ...widget.config, filterRelation: next });
                  }}
                  className="rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
                >
                  {CONFIG_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
        )}

        {filteredRelations.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {relations.length === 0
              ? "No linked Funds or Ventures recorded yet."
              : "No linked entities match this filter."}
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {filteredRelations.map((rel) => (
              <li key={rel.id}>
                <EntityLink
                  entityType={rel.otherEntity.entityType}
                  slug={rel.otherEntity.slug}
                  className="flex flex-col gap-1 rounded-lg border border-border bg-background p-3 transition-colors hover:bg-accent"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">{rel.otherEntity.title}</span>
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs capitalize text-muted-foreground">
                      {rel.relationType.replaceAll("_", " ")}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Stage: {rel.otherEntity.stage} · Status: {rel.status}
                    {rel.amount ? ` · ${currency} ${Number(rel.amount).toLocaleString()}` : ""}
                  </p>
                </EntityLink>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const entities = context.entities ?? [];
  if (entities.length === 0) {
    return <p className="text-sm text-muted-foreground">No Funds or Ventures yet.</p>;
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {entities.map((e) => (
        <li key={e.id}>
          <EntityLink
            entityType={e.entityType}
            slug={e.slug}
            className="flex flex-col gap-1 rounded-lg border border-border bg-background p-3 transition-colors hover:bg-accent"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">{e.title}</span>
              <span className="rounded-full border border-border px-2 py-0.5 text-xs uppercase text-muted-foreground">
                {e.entityType}
              </span>
            </div>
            {e.subtitleOrThesis ? (
              <p className="line-clamp-2 text-xs text-muted-foreground">{e.subtitleOrThesis}</p>
            ) : null}
          </EntityLink>
        </li>
      ))}
    </ul>
  );
}
