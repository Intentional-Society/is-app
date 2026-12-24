"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { HelperText } from "@/components/helper-text";
import { accessLabel } from "@/components/iv/access-select";
import { CommentsThread } from "@/components/iv/comments-thread";
import { LocalTime } from "@/components/local-time";
import { Markdown } from "@/components/markdown";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { apiClient } from "@/lib/api";
import { ivEntityHref } from "@/lib/iv/entities";
import type { IVDocumentDetail, IVEntitySummary } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";
import { cn } from "@/lib/utils";

import { DOCUMENT_TYPE_LABELS, DocumentForm, draftOf } from "./document-form";

function EditDocumentDialog({
  doc,
  entities,
  onSaved,
}: {
  doc: IVDocumentDetail;
  entities: IVEntitySummary[];
  onSaved: (updated: IVDocumentDetail) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => draftOf(doc));

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) setDraft(draftOf(doc));
        setOpen(nextOpen);
      }}
    >
      <DialogTrigger render={<Button variant="primary" size="sm" />}>Edit</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit Learning Commons Artifact</DialogTitle>
          <DialogDescription>Update the title, access controls, Markdown notes, or attached file.</DialogDescription>
        </DialogHeader>
        <DocumentForm
          draft={draft}
          onChange={setDraft}
          spaces={entities}
          fileLabel={doc.fileName ? `Replace Attachment (current: ${doc.fileName})` : "Attach File (max 20 MB)"}
          submitLabel="Save Changes"
          onSaved={(updated) => {
            onSaved(updated);
            setOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

export function DocumentDetailClient({
  initialDocument,
  entities,
}: {
  initialDocument: IVDocumentDetail;
  entities: IVEntitySummary[];
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const detailKey = ["iv", "commons", "detail", initialDocument.slug] as const;

  const { data } = useQuery({
    queryKey: detailKey,
    queryFn: async () =>
      readJson(
        await apiClient.api.iv.commons[":slug"].$get({ param: { slug: initialDocument.slug } }),
        "iv/commons/detail",
      ),
    initialData: { document: initialDocument },
  });

  const doc = data?.document ?? initialDocument;
  const entityMap = new Map(entities.map((e) => [e.id, e]));
  const taggedEntities = doc.taggedEntityIds
    .map((id) => entityMap.get(id))
    .filter((e): e is IVEntitySummary => Boolean(e));

  return (
    <main className="flex flex-col gap-6">
      <Card as="section" className="flex flex-col gap-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Link href="/iv/commons" className="underline hover:text-foreground">
                ← Learning Commons
              </Link>
              <span>·</span>
              <span>{DOCUMENT_TYPE_LABELS[doc.docType]}</span>
              <span>·</span>
              <span>{accessLabel(doc.access, "Members of chosen spaces")}</span>
            </div>
            <h1 className="text-2xl font-bold sm:text-3xl">{doc.title}</h1>
            <div className="text-xs text-muted-foreground">
              Updated <LocalTime iso={doc.updatedAt} withTime />
              {doc.uploadedBy?.displayName ? ` · Uploaded by ${doc.uploadedBy.displayName}` : ""}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {doc.downloadUrl ? (
              <a
                href={doc.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
              >
                Download Attachment{doc.fileName ? ` (${doc.fileName})` : ""}
              </a>
            ) : null}
            {doc.externalUrl ? (
              <a
                href={doc.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: "primary", size: "sm" }))}
              >
                Open External Link
              </a>
            ) : null}
            <a
              href={`/api/iv/commons/${encodeURIComponent(doc.slug)}/export.md`}
              download={`${doc.slug}.md`}
              className={cn(buttonVariants({ variant: "primary", size: "sm" }))}
            >
              Export .md
            </a>
            {doc.canEdit ? (
              <EditDocumentDialog
                doc={doc}
                entities={entities}
                onSaved={(updated) => {
                  queryClient.setQueryData(detailKey, { document: updated });
                  router.refresh();
                }}
              />
            ) : null}
          </div>
        </div>

        {taggedEntities.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs">
            <span className="text-muted-foreground">Tagged spaces:</span>
            {taggedEntities.map((entity) =>
              entity.entityType !== "org" ? (
                <Link
                  key={entity.id}
                  href={ivEntityHref(entity)}
                  className="rounded-md border border-border bg-background px-2 py-0.5 hover:border-primary/40 hover:underline"
                >
                  {entity.title}
                </Link>
              ) : (
                <span key={entity.id} className="rounded-md border border-border bg-background px-2 py-0.5">
                  {entity.title}
                </span>
              ),
            )}
          </div>
        ) : null}
      </Card>

      <Card as="section" className="p-6">
        {doc.markdownContent.trim() ? (
          <Markdown>{doc.markdownContent}</Markdown>
        ) : (
          <HelperText>No Markdown notes attached to this artifact yet.</HelperText>
        )}
      </Card>

      <CommentsThread targetType="document" targetId={doc.id} />
    </main>
  );
}
