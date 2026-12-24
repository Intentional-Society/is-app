import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import type { FundOption } from "@/components/iv/ventures/propose-to-fund-dialog";
import { VentureDetailClient } from "@/components/iv/ventures/venture-detail-client";
import { requireUser, serverApiClient } from "@/lib/api-server";

const loadEntity = cache(async (slug: string) => {
  const res = await serverApiClient.api.iv.entities[":slug"].$get({ param: { slug } });
  if (res.status === 404) return { status: 404 as const };
  if (!res.ok) return { status: res.status };
  const { entity } = await res.json();
  return { entity };
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const result = await loadEntity(slug);
  if ("entity" in result && result.entity && result.entity.entityType !== "fund") {
    return { title: `Venture · ${result.entity.title}` };
  }
  return { title: "status" in result && result.status === 404 ? "Venture not found" : "Venture" };
}

export default async function IVVentureDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  await requireUser();
  const { slug } = await params;
  const result = await loadEntity(slug);
  if ("status" in result) {
    if (result.status === 404) notFound();
    throw new Error(`Failed to load venture ${slug}: ${result.status}`);
  }
  const { entity } = result;
  if (!entity || entity.entityType === "fund") notFound();

  let availableFunds: FundOption[] = [];
  if (entity.canEdit) {
    const fundsRes = await serverApiClient.api.iv.entities.$get({ query: { type: "fund" } });
    if (fundsRes.ok) {
      const { entities } = await fundsRes.json();
      availableFunds = entities.map((f) => ({
        id: f.id,
        title: f.title,
        stage: f.stage,
        currency: f.metadata.currency ?? "USD",
      }));
    }
  }

  return <VentureDetailClient initialEntity={entity} availableFunds={availableFunds} />;
}
