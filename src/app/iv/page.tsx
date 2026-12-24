import type { Metadata } from "next";
import Link from "next/link";

import { HelperText } from "@/components/helper-text";
import { CirclePackingMap } from "@/components/iv/circle-packing-map";
import { DashboardCustomizer } from "@/components/iv/dashboard-customizer";
import { WidgetRenderer } from "@/components/iv/widget-renderer";
import { SectionHeading } from "@/components/section-heading";
import { Badge } from "@/components/ui/badge";
import { Card, cardVariants } from "@/components/ui/card";
import { requireUser, serverApiClient } from "@/lib/api-server";
import { ivEntityHref } from "@/lib/iv/entities";
import { formatMoney } from "@/lib/iv/money";
import type { IVEntitySummary } from "@/lib/iv/types";
import { titleFor } from "@/lib/page-titles";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: titleFor("/iv") };

export default async function IVHomePage() {
  const me = await requireUser();
  const portalRes = await serverApiClient.api.iv.portal.$get();
  if (!portalRes.ok) {
    throw new Error(`Failed to load /api/iv/portal: ${portalRes.status}`);
  }
  const portal = await portalRes.json();

  if (!portal.viewer.isParticipant && !portal.viewer.isIVAdmin) {
    return (
      <Card as="main" className="p-6">
        <h1 className="text-xl font-bold">Intentional Ventures</h1>
        <HelperText className="mt-2">
          This dashboard is for participants in the Intentional Ventures program.
        </HelperText>
        <Link
          href={portal.viewer.programSlug ? `/programs/${portal.viewer.programSlug}` : "/programs"}
          className="mt-4 inline-block text-sm underline"
        >
          {portal.viewer.programSlug ? "View the program →" : "View IS Web Programs →"}
        </Link>
      </Card>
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
          <SectionHeading>Your Active Funds & Ventures</SectionHeading>
          <HelperText as="span" size="xs">
            Showing {portal.myEntities.length}
          </HelperText>
        </div>
        {portal.myEntities.length === 0 ? (
          <Card as="p" className="p-4 text-sm text-muted-foreground">
            You are not a member of any Funds or Ventures yet.
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {portal.myEntities.map((entity) => (
              <Link
                key={entity.id}
                href={ivEntityHref(entity)}
                className={cn(cardVariants({ link: true }), "flex flex-col gap-1.5")}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-card-foreground">{entity.title}</h3>
                  <Badge variant="pill" className="uppercase text-muted-foreground">
                    {entity.entityType} · {entity.stage}
                  </Badge>
                </div>
                {entity.subtitleOrThesis ? (
                  <HelperText className="line-clamp-2">{entity.subtitleOrThesis}</HelperText>
                ) : null}
                <div className="mt-auto flex flex-wrap gap-3 pt-1 text-xs text-muted-foreground">
                  <span>{plural(entity.memberCount, "member")}</span>
                  {entity.entityType === "fund" && entity.financials ? (
                    <span>{formatMoney(entity.financials.committed, entity.financials.currency)} committed</span>
                  ) : entity.approvedFunding ? (
                    <span>{formatMoney(entity.approvedFunding)} approved</span>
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
