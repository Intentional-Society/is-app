import type { Metadata } from "next";
import Link from "next/link";

import { HelperText } from "@/components/helper-text";
import { SystemClient } from "@/components/iv/treasury/system-client";
import { Card } from "@/components/ui/card";
import { requireUser, serverApiClient } from "@/lib/api-server";
import type { IVAdminMemberRow } from "@/lib/iv/types";
import { titleFor } from "@/lib/page-titles";

export const metadata: Metadata = { title: titleFor("/iv/system") };

export default async function IVSystemPage() {
  await requireUser();

  const [treasuryRes, entitiesRes] = await Promise.all([
    serverApiClient.api.iv.treasury.$get(),
    serverApiClient.api.iv.entities.$get({ query: {} }),
  ]);

  if (treasuryRes.status === 403) {
    return (
      <Card as="main" className="p-6">
        <h1 className="text-xl font-bold">IV System & Treasury</h1>
        <HelperText className="mt-2">
          This view is restricted to active Intentional Ventures participants and admins.
        </HelperText>
        <Link href="/programs" className="mt-4 inline-block text-sm underline">
          View IS Web Programs →
        </Link>
      </Card>
    );
  }

  if (!treasuryRes.ok) throw new Error(`Failed to load IV treasury: ${treasuryRes.status}`);
  if (!entitiesRes.ok) throw new Error(`Failed to load IV entities: ${entitiesRes.status}`);

  const [treasuryData, entitiesData] = await Promise.all([treasuryRes.json(), entitiesRes.json()]);

  let initialAdminMembers: IVAdminMemberRow[] | null = null;
  if (treasuryData.viewer.isIVAdmin) {
    const adminRes = await serverApiClient.api.iv.treasury.admin.members.$get();
    if (!adminRes.ok) throw new Error(`Failed to load IV admin members: ${adminRes.status}`);
    initialAdminMembers = (await adminRes.json()).members;
  }

  return (
    <SystemClient
      initialTreasuryData={treasuryData}
      initialEntities={entitiesData.entities}
      initialAdminMembers={initialAdminMembers}
    />
  );
}
