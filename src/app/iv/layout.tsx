import { IVShell } from "@/components/iv/iv-shell";
import { loadMe, serverApiClient } from "@/lib/api-server";
import type { IVViewerTier } from "@/lib/iv/types";

export default async function IVLayout({ children }: { children: React.ReactNode }) {
  // Each page redirects a signed-out visitor to /signin.
  if (!(await loadMe())) return children;

  let tier: IVViewerTier = "is_member";
  let programSlug: string | null = null;
  const res = await serverApiClient.api.iv.portal.$get();
  if (res.ok) {
    const { viewer } = await res.json();
    tier = viewer.tier;
    programSlug = viewer.programSlug;
  }

  return (
    <IVShell tier={tier} programSlug={programSlug}>
      {children}
    </IVShell>
  );
}
