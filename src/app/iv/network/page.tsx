import type { Metadata } from "next";

import { requireUser, serverApiClient } from "@/lib/api-server";
import { titleFor } from "@/lib/page-titles";

import { IVNetworkClient } from "./iv-network-client";

export const metadata: Metadata = { title: titleFor("/iv/network") };

export default async function IVNetworkPage() {
  await requireUser();
  const res = await serverApiClient.api.iv.portal.network.$get({ query: {} });
  if (!res.ok) {
    throw new Error(`Failed to load IV network map: ${res.status}`);
  }
  const initialData = await res.json();

  return <IVNetworkClient initialData={initialData} />;
}
