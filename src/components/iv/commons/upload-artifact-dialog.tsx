"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { AccessSelect } from "@/components/iv/access-select";
import { MarkdownEditor } from "@/components/markdown-editor";
import { Button } from "@/components/ui/button";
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
import type { AccessAudience } from "@/lib/access";
import { apiClient } from "@/lib/api";
import { IV_DOCUMENT_TYPES, type IVDocumentDetail, type IVDocumentType, type IVEntitySummary } from "@/lib/iv/types";
import { trackedFetch } from "@/lib/pending-writes";
import { readJson } from "@/lib/read-json";

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export const DOCUMENT_TYPE_LABELS: Record<IVDocumentType, string> = {
  note: "Note",
  story: "Story",
  meeting_transcript: "Meeting Transcript",
  meeting_summary: "Meeting Summary",
  pitch_deck: "Pitch Deck",
  article_link: "Article Link",
  uploaded_file: "Uploaded File",
};

function toggleId(current: string[], id: string): string[] {
  return current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
}

export function UploadArtifactDialog({
  entities,
  onCreated,
  triggerLabel = "Upload Artifact / New Note",
}: {
  entities: IVEntitySummary[];
  onCreated?: (doc: IVDocumentDetail) => void;
  triggerLabel?: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [docType, setDocType] = useState<IVDocumentType>("note");
  const [visibility, setVisibility] = useState<AccessAudience>("program");
  const [externalUrl, setExternalUrl] = useState("");
  const [markdownContent, setMarkdownContent] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [allowedEntityIds, setAllowedEntityIds] = useState<string[]>([]);
  const [taggedEntityIds, setTaggedEntityIds] = useState<string[]>([]);
  // The document, once made, while its file still hasn't uploaded: a retry updates
  // it rather than making a second one.
  const [awaitingFile, setAwaitingFile] = useState<IVDocumentDetail | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setTitle("");
    setDocType("note");
    setVisibility("program");
    setExternalUrl("");
    setMarkdownContent("");
    setSelectedFile(null);
    setAllowedEntityIds([]);
    setTaggedEntityIds([]);
    setAwaitingFile(null);
    setError(null);
  };

  const close = () => {
    setOpen(false);
    setError(null);
    // The document stays, without its file. Whatever is written next is a new one.
    if (awaitingFile) {
      resetForm();
      void queryClient.invalidateQueries({ queryKey: ["iv", "commons"] });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("Please provide a title.");
      return;
    }
    if (selectedFile && selectedFile.size > MAX_UPLOAD_BYTES) {
      setError("Selected file exceeds the 20 MB limit.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const json = {
        title: trimmedTitle,
        docType,
        markdownContent,
        externalUrl: externalUrl.trim() || null,
        access: { audience: visibility, ...(visibility === "entities" ? { entityIds: allowedEntityIds } : {}) },
        taggedEntityIds,
      };
      const commons = apiClient.api.iv.commons;
      const saved = await readJson(
        await (awaitingFile
          ? commons[":slug"].$patch({ param: { slug: awaitingFile.slug }, json })
          : commons.$post({ json })),
        "Failed to create Learning Commons artifact",
      );
      let finalDoc = saved.document;

      if (selectedFile) {
        setAwaitingFile(finalDoc);
        const formData = new FormData();
        formData.append("file", selectedFile);
        const uploadRes = await trackedFetch(`/api/iv/commons/${encodeURIComponent(finalDoc.slug)}/file`, {
          method: "POST",
          body: formData,
        });
        const body = (await uploadRes.json().catch(() => null)) as {
          document?: IVDocumentDetail;
          error?: string;
        } | null;
        if (!uploadRes.ok || !body?.document) {
          throw new Error(body?.error || "Artifact created, but file upload failed.");
        }
        finalDoc = body.document;
      }

      await queryClient.invalidateQueries({ queryKey: ["iv", "commons"] });
      resetForm();
      setOpen(false);
      onCreated?.(finalDoc);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save artifact.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => (nextOpen ? setOpen(true) : close())}>
      <DialogTrigger render={<Button variant="secondary" />}>{triggerLabel}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Upload Artifact / New Note</DialogTitle>
          <DialogDescription>
            Add a Markdown note, external link, or file attachment to the IV Learning Commons.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="commons-title">Title</Label>
            <Input
              id="commons-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Q3 Portfolio Retrospective"
              maxLength={200}
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="commons-doctype">Type</Label>
              <select
                id="commons-doctype"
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
              <Label htmlFor="commons-visibility">Visibility</Label>
              <AccessSelect
                id="commons-visibility"
                value={visibility}
                onChange={setVisibility}
                entitiesLabel="Members of chosen spaces"
              />
            </div>
          </div>

          {visibility === "entities" ? (
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3">
              <span className="text-xs font-medium text-foreground">
                Allowed Funds & Ventures (members of selected spaces can view)
              </span>
              {entities.length === 0 ? (
                <p className="text-xs text-muted-foreground">No Funds or Ventures available to restrict to.</p>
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
              <span className="text-xs font-medium text-muted-foreground">Tag Funds & Ventures (optional)</span>
              <div className="flex max-h-28 flex-wrap gap-2 overflow-y-auto rounded-lg border border-border p-2.5">
                {entities.map((entity) => {
                  const selected = taggedEntityIds.includes(entity.id);
                  return (
                    <label key={entity.id} className="flex cursor-pointer items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => setTaggedEntityIds((prev) => toggleId(prev, entity.id))}
                      />
                      <span>{entity.title}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="commons-external-url">External URL (optional)</Label>
            <Input
              id="commons-external-url"
              type="url"
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="commons-file">Attachment (optional, max 20 MB)</Label>
            <Input
              id="commons-file"
              type="file"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setSelectedFile(file);
              }}
            />
            <p className="text-xs text-muted-foreground">
              Uploading a <code>.md</code> or <code>.txt</code> file automatically fills the Markdown body if left
              empty.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Markdown Content</Label>
            <MarkdownEditor
              value={markdownContent}
              onChange={setMarkdownContent}
              ariaLabel="Markdown Content"
              placeholder="Write notes, meeting minutes, or a learning story..."
            />
          </div>

          {error ? <p className="text-xs text-destructive">{error}</p> : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={close} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="secondary" disabled={submitting}>
              {submitting ? "Saving…" : "Save Artifact"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
