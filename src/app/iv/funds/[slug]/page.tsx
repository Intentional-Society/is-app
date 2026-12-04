import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { FundDetailClient } from "@/components/iv/funds/fund-detail-client";
import { requireUser, serverApiClient } from "@/lib/api-server";

const loadEntity = cache(async (slug: string) => {
  const res = await serverApiClient.api.iv.entities[":slug"].$get({ param: { slug } });
  if (res.status === 404) return { status: 404 as const };
  if (!res.ok) return { status: res.status };
  const { entity, viewer } = await res.json();
  return { entity, viewer };
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const result = await loadEntity(slug);
  if ("entity" in result && result.entity?.entityType === "fund") {
    return { title: `Fund · ${result.entity.title}` };
  }
  return { title: "status" in result && result.status === 404 ? "Fund not found" : "Fund" };
}

export default async function IVFundDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  await requireUser();
  const { slug } = await params;

  const [result, venturesRes] = await Promise.all([
    loadEntity(slug),
    serverApiClient.api.iv.entities.$get({ query: { type: "venture" } }),
  ]);

  if ("status" in result) {
    if (result.status === 404) notFound();
    throw new Error(`Failed to load fund ${slug}: ${result.status}`);
  }
  const { entity, viewer } = result;
  if (entity?.entityType !== "fund") notFound();

  const ventures = venturesRes.ok ? (await venturesRes.json()).entities : [];

  return <FundDetailClient initialEntity={entity} ventures={ventures} viewer={viewer} />;
}
