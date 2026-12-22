"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { accessLabel } from "@/components/iv/access-select";
import { LocalTime } from "@/components/local-time";
import { MarkdownInline } from "@/components/markdown";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/api";
import {
  IV_DOCUMENT_TYPES,
  type IVDocumentSummary,
  type IVDocumentType,
  type IVEntitySummary,
  type IVViewerTier,
} from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";
import { cn } from "@/lib/utils";

import { DOCUMENT_TYPE_LABELS, UploadArtifactDialog } from "./upload-artifact-dialog";

type CommonsViewer = {
  tier: IVViewerTier;
  isParticipant: boolean;
  isIVAdmin: boolean;
};

export function CommonsClient({
  initialDocuments,
  viewer,
  entities,
  initialQuery,
  initialDocType,
  initialEntityId,
}: {
  initialDocuments: IVDocumentSummary[];
  viewer: CommonsViewer;
  entities: IVEntitySummary[];
  initialQuery: string;
  initialDocType: IVDocumentType | "";
  initialEntityId: string;
}) {
  const [searchInput, setSearchInput] = useState(initialQuery);
  const [appliedQuery, setAppliedQuery] = useState(initialQuery);
  const [selectedDocType, setSelectedDocType] = useState<IVDocumentType | "">(initialDocType);
  const [selectedEntityId, setSelectedEntityId] = useState(initialEntityId);

  const entityMap = new Map(entities.map((e) => [e.id, e]));
  const isInitialFilter =
    appliedQuery === initialQuery && selectedDocType === initialDocType && selectedEntityId === initialEntityId;

  const { data, isFetching, isError } = useQuery({
    queryKey: ["iv", "commons", appliedQuery, selectedDocType, selectedEntityId],
    queryFn: async () =>
      readJson(
        await apiClient.api.iv.commons.$get({
          query: {
            ...(appliedQuery ? { q: appliedQuery } : {}),
            ...(selectedDocType ? { docType: selectedDocType } : {}),
            ...(selectedEntityId ? { entityId: selectedEntityId } : {}),
          },
        }),
        "iv/commons",
      ),
    initialData: isInitialFilter ? { viewer, documents: initialDocuments } : undefined,
  });

  const documents = data?.documents ?? [];
  const canCreate = viewer.isParticipant || viewer.isIVAdmin;
  const hasFilters = Boolean(appliedQuery || selectedDocType || selectedEntityId);

  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Learning Commons</h1>
          <p className="text-sm text-muted-foreground">
            Canonical Markdown knowledge base with entity-restricted access controls, file attachments, and search.
          </p>
        </div>
        {canCreate ? <UploadArtifactDialog entities={entities} /> : null}
      </div>

      <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedQuery(searchInput.trim());
          }}
        >
          <Input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search titles and Markdown notes..."
            aria-label="Search Learning Commons"
            className="min-w-52 flex-1"
          />
          <select
            aria-label="Filter by Fund or Venture"
            value={selectedEntityId}
            onChange={(e) => setSelectedEntityId(e.target.value)}
            className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
          >
            <option value="">All Funds & Ventures</option>
            {entities.map((entity) => (
              <option key={entity.id} value={entity.id}>
                {entity.title} ({entity.entityType})
              </option>
            ))}
          </select>
          <Button type="submit" variant="secondary" size="sm">
            Search
          </Button>
          {hasFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchInput("");
                setAppliedQuery("");
                setSelectedDocType("");
                setSelectedEntityId("");
              }}
            >
              Clear
            </Button>
          ) : null}
        </form>

        <fieldset className="m-0 flex flex-wrap items-center gap-1.5 border-0 p-0" aria-label="Filter by artifact type">
          <Button
            type="button"
            variant={selectedDocType === "" ? "secondary" : "primary"}
            size="xs"
            onClick={() => setSelectedDocType("")}
          >
            All types
          </Button>
          {IV_DOCUMENT_TYPES.map((t) => (
            <Button
              key={t}
              type="button"
              variant={selectedDocType === t ? "secondary" : "primary"}
              size="xs"
              onClick={() => setSelectedDocType((prev) => (prev === t ? "" : t))}
            >
              {DOCUMENT_TYPE_LABELS[t]}
            </Button>
          ))}
        </fieldset>
      </section>

      {isError ? (
        <p className="rounded-xl border border-destructive/40 bg-card p-6 text-sm text-destructive">
          Failed to load Learning Commons artifacts.
        </p>
      ) : documents.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          {isFetching ? "Searching Learning Commons…" : "No matching Learning Commons artifacts found."}
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {documents.map((doc) => {
            const tagged = doc.taggedEntityIds
              .map((id) => entityMap.get(id))
              .filter((e): e is IVEntitySummary => Boolean(e));

            return (
              <article
                key={doc.id}
                className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/40"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <Link href={`/iv/commons/${doc.slug}`} className="text-lg font-semibold hover:underline">
                      {doc.title}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      Updated <LocalTime iso={doc.updatedAt} />
                      {doc.uploadedBy?.displayName ? ` · Uploaded by ${doc.uploadedBy.displayName}` : ""}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
                      {DOCUMENT_TYPE_LABELS[doc.docType]}
                    </span>
                    <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
                      {accessLabel(doc.access, "Members of chosen spaces")}
                    </span>
                    {doc.storagePath ? (
                      <span className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-foreground">
                        Attachment
                      </span>
                    ) : null}
                    {doc.externalUrl ? (
                      <span className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-foreground">
                        Link
                      </span>
                    ) : null}
                  </div>
                </div>

                {tagged.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {tagged.map((entity) => (
                      <span
                        key={entity.id}
                        className="rounded-md border border-border bg-background px-2 py-0.5 text-muted-foreground"
                      >
                        {entity.title}
                      </span>
                    ))}
                  </div>
                ) : null}

                {doc.markdownContent.trim() ? (
                  <div className="line-clamp-3 rounded-lg border border-border bg-background p-3 text-sm text-muted-foreground">
                    <MarkdownInline>{doc.markdownContent}</MarkdownInline>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Link
                    href={`/iv/commons/${doc.slug}`}
                    className={cn(buttonVariants({ variant: "primary", size: "sm" }))}
                  >
                    View Details
                  </Link>
                  <a
                    href={`/api/iv/commons/${encodeURIComponent(doc.slug)}/export.md`}
                    download={`${doc.slug}.md`}
                    className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}
                  >
                    Export .md
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
