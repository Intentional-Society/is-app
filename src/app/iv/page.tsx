import type { Metadata } from "next";
import Link from "next/link";

import { CirclePackingMap } from "@/components/iv/circle-packing-map";
import { DashboardCustomizer } from "@/components/iv/dashboard-customizer";
import { WidgetRenderer } from "@/components/iv/widget-renderer";
import { LocalTime } from "@/components/local-time";
import { Markdown } from "@/components/markdown";
import { loadMe, serverApiClient } from "@/lib/api-server";
import type { IVEntitySummary, IVPublicOverview } from "@/lib/iv/types";
import { titleFor } from "@/lib/page-titles";

// Public IV homepage — opt back in to indexing (root layout is noindex by default).
export const metadata: Metadata = {
  title: titleFor("/iv"),
  robots: { index: true, follow: true },
};

function formatUsd(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
}

function PublicIVView({
  overview,
  isSignedIn,
  isParticipant,
}: {
  overview: IVPublicOverview;
  isSignedIn: boolean;
  isParticipant: boolean;
}) {
  return (
    <main className="flex flex-col gap-6">
      <section className="rounded-xl border border-border bg-card p-6">
        <div className="flex flex-col gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Intentional Society Ecosystem · Public Overview
          </p>
          <h1 className="text-3xl font-bold tracking-tight">Intentional Ventures (IV)</h1>
          <p className="max-w-2xl text-base text-muted-foreground">
            A collaborative venture and funding commons inside Intentional Society — coordinating Funds, Ventures,
            shared sessions, transparent treasury ledgers, and collective learnings.
          </p>

          <div className="flex flex-wrap gap-3 pt-2">
            {isParticipant ? (
              <Link
                href="/iv"
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
              >
                Return to IV Dashboard →
              </Link>
            ) : isSignedIn && overview.programSlug ? (
              <Link
                href={`/programs/${overview.programSlug}`}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
              >
                View IV Program in IS Web →
              </Link>
            ) : !isSignedIn ? (
              <Link
                href="/signin?next=%2Fiv"
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
              >
                Sign in with IS Web →
              </Link>
            ) : null}
          </div>
        </div>
      </section>

      <section aria-label="IV At a Glance" className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Active IVers</p>
          <p className="mt-1 text-2xl font-semibold">{overview.stats.activeMembers}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Funds</p>
          <p className="mt-1 text-2xl font-semibold">{overview.stats.fundsCount}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Ventures & Projects</p>
          <p className="mt-1 text-2xl font-semibold">{overview.stats.venturesCount}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Capital Committed</p>
          <p className="mt-1 text-2xl font-semibold">{formatUsd(overview.stats.totalCommitted)}</p>
          <p className="text-xs text-muted-foreground">{formatUsd(overview.stats.totalDisbursed)} disbursed</p>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Featured Public Funds & Ventures</h2>
        {overview.featuredEntities.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
            {overview.configured
              ? "No public Funds or Ventures published yet."
              : "Attach the Intentional Ventures program feature in /admin/programs to activate IV."}
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {overview.featuredEntities.map((entity) => (
              <div key={entity.id} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-card-foreground">{entity.title}</h3>
                  <span className="rounded-full border border-border px-2 py-0.5 text-xs uppercase text-muted-foreground">
                    {entity.entityType} · {entity.stage}
                  </span>
                </div>
                {entity.subtitleOrThesis ? (
                  <p className="text-sm text-muted-foreground">{entity.subtitleOrThesis}</p>
                ) : null}
                {isSignedIn ? (
                  <Link
                    href={entity.entityType === "fund" ? `/iv/funds/${entity.slug}` : `/iv/ventures/${entity.slug}`}
                    className="pt-1 text-xs underline hover:text-foreground"
                  >
                    Open workspace →
                  </Link>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      {overview.featuredStories.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Published Learning Commons Stories</h2>
          <div className="flex flex-col gap-3">
            {overview.featuredStories.map((story) => (
              <article key={story.id} className="rounded-xl border border-border bg-card p-5">
                <h3 className="text-base font-semibold">{story.title}</h3>
                <div className="mt-2 text-sm text-muted-foreground">
                  <Markdown>{story.markdownContent}</Markdown>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {overview.upcomingPublicSessions.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Upcoming Public Sessions</h2>
          <ul className="flex flex-col gap-2">
            {overview.upcomingPublicSessions.map((session) => (
              <li key={session.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{session.title}</span>
                  <span className="text-xs text-muted-foreground">
                    <LocalTime iso={session.startsAt} withTime />
                  </span>
                </div>
                {session.description ? (
                  <p className="mt-1 text-sm text-muted-foreground">{session.description}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}

export default async function IVHomePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  const me = await loadMe();
  const forcePublic = view === "public";

  if (!me || forcePublic) {
    const publicRes = await serverApiClient.api.iv.public.$get();
    if (!publicRes.ok) {
      throw new Error(`Failed to load /api/iv/public: ${publicRes.status}`);
    }
    const overview = await publicRes.json();

    let isParticipant = false;
    if (me) {
      const portalRes = await serverApiClient.api.iv.portal.$get();
      if (portalRes.ok) {
        const portal = await portalRes.json();
        isParticipant = portal.viewer.isParticipant || portal.viewer.isIVAdmin;
      }
    }

    return <PublicIVView overview={overview} isSignedIn={Boolean(me)} isParticipant={isParticipant} />;
  }

  const portalRes = await serverApiClient.api.iv.portal.$get();
  if (!portalRes.ok) {
    throw new Error(`Failed to load /api/iv/portal: ${portalRes.status}`);
  }
  const portal = await portalRes.json();

  if (!portal.viewer.isParticipant && !portal.viewer.isIVAdmin) {
    const publicRes = await serverApiClient.api.iv.public.$get();
    if (!publicRes.ok) {
      throw new Error(`Failed to load /api/iv/public: ${publicRes.status}`);
    }
    return <PublicIVView overview={await publicRes.json()} isSignedIn isParticipant={false} />;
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
          sessions: portal.upcomingSessions,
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
