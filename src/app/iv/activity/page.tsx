import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { HelperText } from "@/components/helper-text";
import { ActivityLog } from "@/components/iv/activity-log";
import { requireUser, serverApiClient } from "@/lib/api-server";
import { isIVActivitySource } from "@/lib/iv/types";
import { titleFor } from "@/lib/page-titles";

export const metadata: Metadata = { title: titleFor("/iv/activity") };

// The full IV activity log (docs/design-iv-activity-feed.md). `?sources=a,b`
// pre-selects the filter chips, as the dashboard widget's link does.
export default async function IVActivityPage({ searchParams }: { searchParams: Promise<{ sources?: string }> }) {
  await requireUser();
  const portalRes = await serverApiClient.api.iv.portal.$get();
  if (!portalRes.ok) throw new Error(`Failed to load /api/iv/portal: ${portalRes.status}`);
  const { viewer } = await portalRes.json();
  if (!viewer.isParticipant && !viewer.isIVAdmin) notFound();

  const { sources } = await searchParams;
  const initialSources = (sources ?? "").split(",").filter(isIVActivitySource);

  return (
    <main className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Activity</h1>
          <HelperText>Everything IVers did, newest first.</HelperText>
        </div>
        <Link href="/iv" className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-muted">
          ← IV Dashboard
        </Link>
      </div>
      <ActivityLog initialSources={initialSources} />
    </main>
  );
}
