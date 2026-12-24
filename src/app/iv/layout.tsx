import { IVShell } from "@/components/iv/iv-shell";
import { loadMe, serverApiClient } from "@/lib/api-server";

export default async function IVLayout({ children }: { children: React.ReactNode }) {
  // Each page redirects a signed-out visitor to /signin.
  if (!(await loadMe())) return children;

  const res = await serverApiClient.api.iv.viewer.$get();
  if (!res.ok) throw new Error(`Failed to load /api/iv/viewer: ${res.status}`);
  const { viewer } = await res.json();

  return (
    <IVShell tier={viewer.tier} programSlug={viewer.programSlug}>
      {children}
    </IVShell>
  );
}
