import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ActivityLog } from "@/components/iv/activity-log";
import { IVPage } from "@/components/iv/iv-page";
import { buttonVariants } from "@/components/ui/button";
import { requireUser, serverApiClient } from "@/lib/api-server";
import { isIVActivitySource } from "@/lib/iv/types";
import { titleFor } from "@/lib/page-titles";

export const metadata: Metadata = { title: titleFor("/iv/activity") };

// The full IV activity log (docs/design-iv-activity-feed.md). `?sources=a,b`
// pre-selects the filter chips, as the dashboard widget's link does.
export default async function IVActivityPage({ searchParams }: { searchParams: Promise<{ sources?: string }> }) {
  await requireUser();
  const res = await serverApiClient.api.iv.viewer.$get();
  if (!res.ok) throw new Error(`Failed to load /api/iv/viewer: ${res.status}`);
  const { viewer } = await res.json();
  if (!viewer.isParticipant && !viewer.isIVAdmin) notFound();

  const { sources } = await searchParams;
  const initialSources = (sources ?? "").split(",").filter(isIVActivitySource);

  return (
    <IVPage
      title="Activity"
      subtitle="Everything IVers did, newest first."
      actions={
        <Link href="/iv" className={buttonVariants({ size: "sm" })}>
          ← IV Dashboard
        </Link>
      }
    >
      <ActivityLog initialSources={initialSources} />
    </IVPage>
  );
}
