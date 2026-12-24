"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { accessLabel } from "@/components/iv/access-select";
import { LocalTime } from "@/components/local-time";
import { MarkdownInline } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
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

import { DOCUMENT_TYPE_LABELS } from "./document-form";
import { UploadArtifactDialog } from "./upload-artifact-dialog";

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
          <HelperText>
            Canonical Markdown knowledge base with entity-restricted access controls, file attachments, and search.
          </HelperText>
        </div>
        {canCreate ? <UploadArtifactDialog entities={entities} /> : null}
      </div>

      <Card as="section" className="flex flex-col gap-3 p-4">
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
          <Select aria-label="Filter by Fund or Venture" value={selectedEntityId} onValueChange={setSelectedEntityId}>
            <option value="">All Funds & Ventures</option>
            {entities.map((entity) => (
              <option key={entity.id} value={entity.id}>
                {entity.title} ({entity.entityType})
              </option>
            ))}
          </Select>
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
      </Card>

      {isError ? (
        <ErrorText className="rounded-xl border border-destructive/40 bg-card p-6">
          Failed to load Learning Commons artifacts.
        </ErrorText>
      ) : documents.length === 0 ? (
        <Card as="p" className="p-6 text-sm text-muted-foreground">
          {isFetching ? "Searching Learning Commons…" : "No matching Learning Commons artifacts found."}
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {documents.map((doc) => {
            const tagged = doc.taggedEntityIds
              .map((id) => entityMap.get(id))
              .filter((e): e is IVEntitySummary => Boolean(e));

            return (
              <Card as="article" key={doc.id} className="flex flex-col gap-3 transition-colors hover:border-primary/40">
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
                    <Badge variant="pill" className="text-muted-foreground">
                      {DOCUMENT_TYPE_LABELS[doc.docType]}
                    </Badge>
                    <Badge variant="pill" className="text-muted-foreground">
                      {accessLabel(doc.access, "Members of chosen spaces")}
                    </Badge>
                    {doc.storagePath ? (
                      <Badge variant="pill" className="bg-muted/50 text-foreground">
                        Attachment
                      </Badge>
                    ) : null}
                    {doc.externalUrl ? (
                      <Badge variant="pill" className="bg-muted/50 text-foreground">
                        Link
                      </Badge>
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
                  <Card tone="inset" className="line-clamp-3 text-sm text-muted-foreground">
                    <MarkdownInline>{doc.markdownContent}</MarkdownInline>
                  </Card>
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
              </Card>
            );
          })}
        </div>
      )}
    </main>
  );
}
