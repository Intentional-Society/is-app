"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import type { IVEntityStage, IVEntitySummary } from "@/lib/iv/types";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";

const VIEW_W = 640;
const VIEW_H = 400;
const VIEW_PADDING = 20;
const CIRCLE_GAP = 8;

type PackedCircle = {
  entity: IVEntitySummary;
  cx: number;
  cy: number;
  r: number;
};

type PlacedRaw = {
  x: number;
  y: number;
  r: number;
  entity: IVEntitySummary;
};

function circleIntersections(
  ax: number,
  ay: number,
  ra: number,
  bx: number,
  by: number,
  rb: number,
): Array<{ x: number; y: number }> {
  const dx = bx - ax;
  const dy = by - ay;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6 || d > ra + rb || d < Math.abs(ra - rb)) return [];
  const a = (ra * ra - rb * rb + d * d) / (2 * d);
  const h2 = ra * ra - a * a;
  const h = h2 > 0 ? Math.sqrt(h2) : 0;
  const mx = ax + (a * dx) / d;
  const my = ay + (a * dy) / d;
  if (h < 1e-6) return [{ x: mx, y: my }];
  const rx = (-dy * h) / d;
  const ry = (dx * h) / d;
  return [
    { x: mx + rx, y: my + ry },
    { x: mx - rx, y: my - ry },
  ];
}

function packEntities(entities: IVEntitySummary[]): PackedCircle[] {
  if (entities.length === 0) return [];

  const sorted = [...entities].sort((a, b) => {
    const diff = Math.max(1, b.memberCount) - Math.max(1, a.memberCount);
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });

  const placed: PlacedRaw[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const entity = sorted[i];
    const r = 30 * Math.sqrt(Math.max(1, entity.memberCount));

    if (i === 0) {
      placed.push({ x: 0, y: 0, r, entity });
      continue;
    }

    if (i === 1) {
      placed.push({ x: placed[0].r + r + CIRCLE_GAP, y: 0, r, entity });
      continue;
    }

    const candidates: Array<{ x: number; y: number }> = [];
    for (let j = 0; j < placed.length; j++) {
      for (let k = j + 1; k < placed.length; k++) {
        const pts = circleIntersections(
          placed[j].x,
          placed[j].y,
          placed[j].r + r + CIRCLE_GAP,
          placed[k].x,
          placed[k].y,
          placed[k].r + r + CIRCLE_GAP,
        );
        candidates.push(...pts);
      }
      const dist = placed[j].r + r + CIRCLE_GAP;
      for (let step = 0; step < 12; step++) {
        const angle = (step * Math.PI * 2) / 12;
        candidates.push({
          x: placed[j].x + Math.cos(angle) * dist,
          y: placed[j].y + Math.sin(angle) * dist,
        });
      }
    }

    let cxSum = 0;
    let cySum = 0;
    for (const p of placed) {
      cxSum += p.x;
      cySum += p.y;
    }
    const cxMean = cxSum / placed.length;
    const cyMean = cySum / placed.length;

    let best: { x: number; y: number; dist2: number } | null = null;
    for (const cand of candidates) {
      let overlaps = false;
      for (const p of placed) {
        const minDist = p.r + r + CIRCLE_GAP - 0.5;
        if (Math.hypot(cand.x - p.x, cand.y - p.y) < minDist) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      const dx = cand.x - cxMean;
      const dy = cand.y - cyMean;
      const dist2 = dx * dx + dy * dy;
      if (!best || dist2 < best.dist2) {
        best = { x: cand.x, y: cand.y, dist2 };
      }
    }

    if (best) {
      placed.push({ x: best.x, y: best.y, r, entity });
    } else {
      placed.push({ x: placed[placed.length - 1].x + placed[placed.length - 1].r + r + CIRCLE_GAP, y: 0, r, entity });
    }
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of placed) {
    if (p.x - p.r < minX) minX = p.x - p.r;
    if (p.x + p.r > maxX) maxX = p.x + p.r;
    if (p.y - p.r < minY) minY = p.y - p.r;
    if (p.y + p.r > maxY) maxY = p.y + p.r;
  }

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const scale = Math.min((VIEW_W - 2 * VIEW_PADDING) / spanX, (VIEW_H - 2 * VIEW_PADDING) / spanY);
  const cappedScale = placed.length === 1 ? Math.min(scale, 2.2) : scale;

  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;

  return placed.map((p) => ({
    entity: p.entity,
    cx: VIEW_W / 2 + (p.x - midX) * cappedScale,
    cy: VIEW_H / 2 + (p.y - midY) * cappedScale,
    r: Math.max(18, p.r * cappedScale),
  }));
}

function entityTone(entity: IVEntitySummary): {
  fill: string;
  stroke: string;
  badgeClass: string;
  kindLabel: string;
} {
  if (entity.entityType === "fund") {
    return {
      fill: "color-mix(in oklch, var(--primary) 16%, var(--card))",
      stroke: "var(--primary)",
      badgeClass: "bg-primary/15 text-primary",
      kindLabel: "Fund",
    };
  }
  if (entity.affiliation === "internal_iv") {
    return {
      fill: "color-mix(in oklch, var(--success) 16%, var(--card))",
      stroke: "var(--success)",
      badgeClass: "bg-success/15 text-success",
      kindLabel: "Internal Venture",
    };
  }
  return {
    fill: "color-mix(in oklch, var(--chart-4) 16%, var(--card))",
    stroke: "var(--chart-4)",
    badgeClass: "bg-muted text-muted-foreground",
    kindLabel: "External Project",
  };
}

function stageDashArray(stage: IVEntityStage): string | undefined {
  switch (stage) {
    case "proposal":
      return "6 4";
    case "idea":
      return "2 4";
    default:
      return undefined;
  }
}

function formatUsd(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
}

function entityHref(entity: IVEntitySummary): `/iv/funds/${string}` | `/iv/ventures/${string}` {
  return entity.entityType === "fund" ? `/iv/funds/${entity.slug}` : `/iv/ventures/${entity.slug}`;
}

export function CirclePackingMap({ entities }: { entities: IVEntitySummary[] }) {
  const [stageFilter, setStageFilter] = useState<"all" | IVEntityStage>("all");
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const filtered = useMemo(
    () => (stageFilter === "all" ? entities : entities.filter((e) => e.stage === stageFilter)),
    [entities, stageFilter],
  );

  const packed = useMemo(() => packEntities(filtered), [filtered]);
  const activeEntity = useMemo(
    () => (hoveredId ? (filtered.find((e) => e.id === hoveredId) ?? null) : null),
    [filtered, hoveredId],
  );

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">IV Ecosystem Map</h2>
          <p className="text-xs text-muted-foreground">
            Funds &amp; Ventures sized by active members. Click any bubble to open its space.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(["all", "active", "proposal", "idea", "closed"] as const).map((stage) => (
            <button
              key={stage}
              type="button"
              onClick={() => setStageFilter(stage)}
              className={cn(
                "rounded-full border px-2.5 py-1 capitalize transition-colors",
                stageFilter === stage
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:bg-muted",
              )}
            >
              {stage}
            </button>
          ))}
        </div>
      </div>

      {packed.length === 0 ? (
        <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-border bg-background/50 p-4 text-sm text-muted-foreground">
          {entities.length === 0
            ? "No visible Funds or Ventures to map yet."
            : `No ${stageFilter} Funds or Ventures found.`}
        </div>
      ) : (
        <div className="relative aspect-[16/10] w-full overflow-hidden rounded-lg border border-border bg-canvas">
          <svg
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden
          >
            {packed.map((node) => {
              const tone = entityTone(node.entity);
              const isHovered = hoveredId === node.entity.id;
              return (
                <circle
                  key={node.entity.id}
                  cx={node.cx}
                  cy={node.cy}
                  r={node.r}
                  fill={tone.fill}
                  stroke={tone.stroke}
                  strokeWidth={isHovered ? 3 : 2}
                  strokeDasharray={stageDashArray(node.entity.stage)}
                  opacity={node.entity.stage === "closed" ? 0.6 : 1}
                />
              );
            })}
          </svg>

          {packed.map((node) => {
            const diameterPctX = ((node.r * 2) / VIEW_W) * 100;
            const diameterPctY = ((node.r * 2) / VIEW_H) * 100;
            const leftPct = ((node.cx - node.r) / VIEW_W) * 100;
            const topPct = ((node.cy - node.r) / VIEW_H) * 100;
            const compact = node.r < 34;

            return (
              <Link
                key={node.entity.id}
                href={entityHref(node.entity)}
                onMouseEnter={() => setHoveredId(node.entity.id)}
                onMouseLeave={() => setHoveredId((cur) => (cur === node.entity.id ? null : cur))}
                onFocus={() => setHoveredId(node.entity.id)}
                onBlur={() => setHoveredId((cur) => (cur === node.entity.id ? null : cur))}
                title={`${node.entity.title} (${node.entity.entityType} · ${node.entity.stage} · ${node.entity.memberCount} members)`}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${diameterPctX}%`,
                  height: `${diameterPctY}%`,
                }}
                className="absolute flex flex-col items-center justify-center rounded-full p-1.5 text-center transition-transform duration-150 hover:z-10 hover:scale-105 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span
                  className={cn(
                    "line-clamp-2 font-medium text-foreground",
                    compact ? "text-[10px] leading-tight" : "text-xs leading-snug",
                  )}
                >
                  {node.entity.title}
                </span>
                {!compact ? (
                  <span className="mt-0.5 text-[10px] text-muted-foreground">
                    {plural(node.entity.memberCount, "member")}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-2.5 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border-2 border-primary bg-primary/20" />
            Fund
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border-2 border-success bg-success/20" />
            Internal Venture
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border-2 border-muted-foreground bg-muted" />
            External Project
          </span>
          <span className="hidden sm:inline text-border">|</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-foreground/60" />
            Active
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-foreground/60" />
            Proposal
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dotted border-foreground/60" />
            Idea
          </span>
        </div>

        <div className="min-h-4 text-right">
          {activeEntity ? (
            <span className="font-medium text-foreground">
              {activeEntity.title} · {entityTone(activeEntity).kindLabel} · {activeEntity.stage} ·{" "}
              {activeEntity.memberCount} members
              {activeEntity.entityType === "fund" && activeEntity.financials
                ? ` · ${formatUsd(activeEntity.financials.committed)} committed`
                : activeEntity.approvedFunding
                  ? ` · ${formatUsd(activeEntity.approvedFunding)} approved`
                  : ""}
            </span>
          ) : (
            <span>Hover or focus a bubble for live metrics</span>
          )}
        </div>
      </div>
    </section>
  );
}
