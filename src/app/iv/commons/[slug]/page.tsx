import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { DocumentDetailClient } from "@/components/iv/commons/document-detail-client";
import { requireUser, serverApiClient } from "@/lib/api-server";

const loadDocument = cache(async (slug: string) => {
  const res = await serverApiClient.api.iv.commons[":slug"].$get({ param: { slug } });
  if (res.status === 404) return { status: 404 as const };
  if (!res.ok) return { status: res.status };
  const { document } = await res.json();
  return { document };
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const result = await loadDocument(slug);
  if ("document" in result && result.document) {
    return { title: `Learning Commons · ${result.document.title}` };
  }
  return { title: "status" in result && result.status === 404 ? "Document not found" : "Learning Commons" };
}

export default async function IVCommonsDocumentPage({ params }: { params: Promise<{ slug: string }> }) {
  await requireUser();
  const { slug } = await params;

  const [docResult, entitiesRes] = await Promise.all([
    loadDocument(slug),
    serverApiClient.api.iv.entities.$get({ query: {} }),
  ]);

  if ("status" in docResult) {
    if (docResult.status === 404) notFound();
    throw new Error(`Failed to load Learning Commons document ${slug}: ${docResult.status}`);
  }

  const entities = entitiesRes.ok ? (await entitiesRes.json()).entities : [];

  return <DocumentDetailClient initialDocument={docResult.document} entities={entities} />;
}
