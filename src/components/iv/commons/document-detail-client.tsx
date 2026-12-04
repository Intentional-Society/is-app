"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { CommentsThread } from "@/components/iv/comments-thread";
import { LocalTime } from "@/components/local-time";
import { Markdown } from "@/components/markdown";
import { MarkdownEditor } from "@/components/markdown-editor";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api";
import {
  IV_DOCUMENT_TYPES,
  IV_DOCUMENT_VISIBILITIES,
  type IVDocumentDetail,
  type IVDocumentType,
  type IVDocumentVisibility,
  type IVEntitySummary,
} from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";
import { cn } from "@/lib/utils";

import { DOCUMENT_TYPE_LABELS, DOCUMENT_VISIBILITY_LABELS } from "./upload-artifact-dialog";

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

function toggleId(current: string[], id: string): string[] {
  return current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
}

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
  const [title, setTitle] = useState(doc.title);
  const [docType, setDocType] = useState<IVDocumentType>(doc.docType);
  const [visibility, setVisibility] = useState<IVDocumentVisibility>(doc.visibility);
  const [externalUrl, setExternalUrl] = useState(doc.externalUrl ?? "");
  const [markdownContent, setMarkdownContent] = useState(doc.markdownContent);
  const [allowedEntityIds, setAllowedEntityIds] = useState<string[]>(doc.allowedEntityIds);
  const [taggedEntityIds, setTaggedEntityIds] = useState<string[]>(doc.taggedEntityIds);
  const [replacementFile, setReplacementFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const syncFromDoc = (source: IVDocumentDetail) => {
    setTitle(source.title);
    setDocType(source.docType);
    setVisibility(source.visibility);
    setExternalUrl(source.externalUrl ?? "");
    setMarkdownContent(source.markdownContent);
    setAllowedEntityIds(source.allowedEntityIds);
    setTaggedEntityIds(source.taggedEntityIds);
    setReplacementFile(null);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("Title cannot be empty.");
      return;
    }
    if (replacementFile && replacementFile.size > MAX_UPLOAD_BYTES) {
      setError("Selected file exceeds the 20 MB limit.");
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const updated = await readJson(
        await apiClient.api.iv.commons[":slug"].$patch({
          param: { slug: doc.slug },
          json: {
            title: trimmedTitle,
            docType,
            visibility,
            externalUrl: externalUrl.trim() || null,
            markdownContent,
            allowedEntityIds: visibility === "entity_restricted" ? allowedEntityIds : [],
            taggedEntityIds,
          },
        }),
        "Failed to update artifact",
      );

      let finalDoc = updated.document;

      if (replacementFile) {
        const formData = new FormData();
        formData.append("file", replacementFile);
        const uploadRes = await fetch(`/api/iv/commons/${encodeURIComponent(doc.slug)}/file`, {
          method: "POST",
          body: formData,
        });
        if (!uploadRes.ok) {
          const body = (await uploadRes.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error || "Document updated, but file upload failed.");
        }
        const uploaded = (await uploadRes.json()) as { document: IVDocumentDetail };
        finalDoc = uploaded.document;
      }

      onSaved(finalDoc);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save changes.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) syncFromDoc(doc);
        setOpen(nextOpen);
      }}
    >
      <DialogTrigger render={<Button variant="primary" size="sm" />}>Edit</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit Learning Commons Artifact</DialogTitle>
          <DialogDescription>Update the title, access controls, Markdown notes, or attached file.</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="edit-commons-title">Title</Label>
            <Input
              id="edit-commons-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-commons-doctype">Type</Label>
              <select
                id="edit-commons-doctype"
                value={docType}
                onChange={(e) => setDocType(e.target.value as IVDocumentType)}
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                {IV_DOCUMENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {DOCUMENT_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-commons-visibility">Visibility</Label>
              <select
                id="edit-commons-visibility"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as IVDocumentVisibility)}
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                {IV_DOCUMENT_VISIBILITIES.map((v) => (
                  <option key={v} value={v}>
                    {DOCUMENT_VISIBILITY_LABELS[v]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {visibility === "entity_restricted" ? (
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3">
              <span className="text-xs font-medium text-foreground">
                Allowed Funds & Ventures (members of selected spaces can view)
              </span>
              {entities.length === 0 ? (
                <p className="text-xs text-muted-foreground">No Funds or Ventures available.</p>
              ) : (
                <div className="grid max-h-36 gap-1.5 overflow-y-auto sm:grid-cols-2">
                  {entities.map((entity) => (
                    <label key={entity.id} className="flex cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={allowedEntityIds.includes(entity.id)}
                        onChange={() => setAllowedEntityIds((prev) => toggleId(prev, entity.id))}
                      />
                      <span className="truncate">
                        {entity.title} ({entity.entityType})
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {entities.length > 0 ? (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-muted-foreground">Tagged Funds & Ventures</span>
              <div className="flex max-h-28 flex-wrap gap-2 overflow-y-auto rounded-lg border border-border p-2.5">
                {entities.map((entity) => (
                  <label key={entity.id} className="flex cursor-pointer items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={taggedEntityIds.includes(entity.id)}
                      onChange={() => setTaggedEntityIds((prev) => toggleId(prev, entity.id))}
                    />
                    <span>{entity.title}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="edit-commons-url">External URL</Label>
            <Input
              id="edit-commons-url"
              type="url"
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="edit-commons-file">
              {doc.fileName ? `Replace Attachment (current: ${doc.fileName})` : "Attach File (max 20 MB)"}
            </Label>
            <Input
              id="edit-commons-file"
              type="file"
              onChange={(e) => setReplacementFile(e.target.files?.[0] ?? null)}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Markdown Content</Label>
            <MarkdownEditor value={markdownContent} onChange={setMarkdownContent} ariaLabel="Markdown Content" />
          </div>

          {error ? <p className="text-xs text-destructive">{error}</p> : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="secondary" disabled={saving}>
              {saving ? "Saving…" : "Save Changes"}
            </Button>
          </DialogFooter>
        </form>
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
      <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Link href="/iv/commons" className="underline hover:text-foreground">
                ← Learning Commons
              </Link>
              <span>·</span>
              <span>{DOCUMENT_TYPE_LABELS[doc.docType]}</span>
              <span>·</span>
              <span>{doc.visibility}</span>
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
                  void queryClient.invalidateQueries({ queryKey: ["iv", "commons"] });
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
              entity.entityType === "fund" ? (
                <Link
                  key={entity.id}
                  href={`/iv/funds/${entity.slug}`}
                  className="rounded-md border border-border bg-background px-2 py-0.5 hover:border-primary/40 hover:underline"
                >
                  {entity.title}
                </Link>
              ) : entity.entityType === "venture" ? (
                <Link
                  key={entity.id}
                  href={`/iv/ventures/${entity.slug}`}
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
      </section>

      <section className="rounded-xl border border-border bg-card p-6">
        {doc.markdownContent.trim() ? (
          <Markdown>{doc.markdownContent}</Markdown>
        ) : (
          <p className="text-sm text-muted-foreground">No Markdown notes attached to this artifact yet.</p>
        )}
      </section>

      <CommentsThread targetType="document" targetId={doc.id} />
    </main>
  );
}
