import type { Metadata } from "next";
import Link from "next/link";

import { CirclePackingMap } from "@/components/iv/circle-packing-map";
import { DashboardCustomizer } from "@/components/iv/dashboard-customizer";
import { WidgetRenderer } from "@/components/iv/widget-renderer";
import { requireUser, serverApiClient } from "@/lib/api-server";
import type { IVEntitySummary } from "@/lib/iv/types";
import { titleFor } from "@/lib/page-titles";

export const metadata: Metadata = { title: titleFor("/iv") };

function formatUsd(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
}

export default async function IVHomePage() {
  const me = await requireUser();
  const portalRes = await serverApiClient.api.iv.portal.$get();
  if (!portalRes.ok) {
    throw new Error(`Failed to load /api/iv/portal: ${portalRes.status}`);
  }
  const portal = await portalRes.json();

  if (!portal.viewer.isParticipant && !portal.viewer.isIVAdmin) {
    return (
      <main className="rounded-xl border border-border bg-card p-6">
        <h1 className="text-xl font-bold">Intentional Ventures</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This dashboard is for participants in the Intentional Ventures program.
        </p>
        <Link
          href={portal.viewer.programSlug ? `/programs/${portal.viewer.programSlug}` : "/programs"}
          className="mt-4 inline-block text-sm underline"
        >
          {portal.viewer.programSlug ? "View the program →" : "View IS Web Programs →"}
        </Link>
      </main>
    );
  }

  const greeting = me.profile?.displayName ? `Welcome, ${me.profile.displayName}` : "Welcome back";

  let mapEntities: IVEntitySummary[] = portal.myEntities;
  const entitiesRes = await serverApiClient.api.iv.entities.$get({ query: {} });
  if (entitiesRes.ok) {
    const entitiesData = await entitiesRes.json();
    if (entitiesData.entities.length > 0) {
      mapEntities = entitiesData.entities;
    }
  }

  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">IV Dashboard</h1>
          <p className="font-serif italic text-muted-foreground">{greeting}.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Link href="/iv/funds" className="rounded-md border border-border px-3 py-1.5 hover:bg-muted">
            Browse Funds
          </Link>
          <Link href="/iv/ventures" className="rounded-md border border-border px-3 py-1.5 hover:bg-muted">
            Browse Ventures
          </Link>
          <Link href="/iv/network" className="rounded-md border border-border px-3 py-1.5 hover:bg-muted">
            Network Map
          </Link>
          <DashboardCustomizer initialWidgets={portal.dashboardWidgets} />
        </div>
      </div>

      <WidgetRenderer
        widgets={portal.dashboardWidgets}
        context={{
          stats: portal.stats,
          entities: portal.myEntities,
          decisions: portal.recentDecisions,
          events: portal.upcomingEvents,
        }}
      />

      <CirclePackingMap entities={mapEntities} />

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Your Active Funds & Ventures</h2>
          <span className="text-xs text-muted-foreground">Showing {portal.myEntities.length}</span>
        </div>
        {portal.myEntities.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
            You are not a member of any Funds or Ventures yet.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {portal.myEntities.map((entity) => (
              <Link
                key={entity.id}
                href={entity.entityType === "fund" ? `/iv/funds/${entity.slug}` : `/iv/ventures/${entity.slug}`}
                className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-accent"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-card-foreground">{entity.title}</h3>
                  <span className="rounded-full border border-border px-2 py-0.5 text-xs uppercase text-muted-foreground">
                    {entity.entityType} · {entity.stage}
                  </span>
                </div>
                {entity.subtitleOrThesis ? (
                  <p className="line-clamp-2 text-sm text-muted-foreground">{entity.subtitleOrThesis}</p>
                ) : null}
                <div className="mt-auto flex flex-wrap gap-3 pt-1 text-xs text-muted-foreground">
                  <span>{entity.memberCount} members</span>
                  {entity.entityType === "fund" && entity.financials ? (
                    <span>{formatUsd(entity.financials.committed)} committed</span>
                  ) : entity.approvedFunding ? (
                    <span>{formatUsd(entity.approvedFunding)} approved</span>
                  ) : null}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
