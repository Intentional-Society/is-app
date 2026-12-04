import { IVShell } from "@/components/iv/iv-shell";
import { loadMe, serverApiClient } from "@/lib/api-server";
import type { IVViewerTier } from "@/lib/iv/types";

export default async function IVLayout({ children }: { children: React.ReactNode }) {
  const me = await loadMe();

  let tier: IVViewerTier = "visitor";
  let programSlug: string | null = null;

  if (me) {
    const res = await serverApiClient.api.iv.portal.$get();
    if (res.ok) {
      const data = await res.json();
      tier = data.viewer.tier;
      programSlug = data.viewer.programSlug;
    } else {
      tier = "is_member";
    }
  } else {
    const res = await serverApiClient.api.iv.public.$get();
    if (res.ok) {
      const data = await res.json();
      programSlug = data.programSlug;
    }
  }

  return (
    <IVShell tier={tier} programSlug={programSlug}>
      {children}
    </IVShell>
  );
}
