import type { Metadata } from "next";

import { CommonsClient } from "@/components/iv/commons/commons-client";
import { requireUser, serverApiClient } from "@/lib/api-server";
import { IV_DOCUMENT_TYPES, type IVDocumentType } from "@/lib/iv/types";
import { titleFor } from "@/lib/page-titles";

export const metadata: Metadata = { title: titleFor("/iv/commons") };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isDocumentType = (value: string | undefined): value is IVDocumentType =>
  value !== undefined && (IV_DOCUMENT_TYPES as readonly string[]).includes(value);

export default async function IVCommonsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; docType?: string; entityId?: string }>;
}) {
  await requireUser();
  const { q, docType: docTypeParam, entityId: entityIdParam } = await searchParams;
  const queryText = q?.trim() ?? "";
  const initialDocType = isDocumentType(docTypeParam) ? docTypeParam : "";
  const initialEntityId = entityIdParam && UUID_RE.test(entityIdParam) ? entityIdParam : "";

  const [commonsRes, entitiesRes] = await Promise.all([
    serverApiClient.api.iv.commons.$get({
      query: {
        ...(queryText ? { q: queryText } : {}),
        ...(initialDocType ? { docType: initialDocType } : {}),
        ...(initialEntityId ? { entityId: initialEntityId } : {}),
      },
    }),
    serverApiClient.api.iv.entities.$get({ query: {} }),
  ]);

  if (!commonsRes.ok) throw new Error(`Failed to load Learning Commons: ${commonsRes.status}`);
  const { documents, viewer } = await commonsRes.json();
  const entities = entitiesRes.ok ? (await entitiesRes.json()).entities : [];

  return (
    <CommonsClient
      initialDocuments={documents}
      viewer={viewer}
      entities={entities}
      initialQuery={queryText}
      initialDocType={initialDocType}
      initialEntityId={initialEntityId}
    />
  );
}
