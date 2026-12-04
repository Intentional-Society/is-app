"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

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

export const DOCUMENT_VISIBILITY_LABELS: Record<IVDocumentVisibility, string> = {
  private: "Private (Only me)",
  entity_restricted: "Entity Restricted (Selected Funds/Ventures)",
  iv_internal: "IV Internal (All IV participants)",
  is_web_public: "IS Web Public (All IS members)",
  public: "Public (Anyone)",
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
  const [visibility, setVisibility] = useState<IVDocumentVisibility>("iv_internal");
  const [externalUrl, setExternalUrl] = useState("");
  const [markdownContent, setMarkdownContent] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [allowedEntityIds, setAllowedEntityIds] = useState<string[]>([]);
  const [taggedEntityIds, setTaggedEntityIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setTitle("");
    setDocType("note");
    setVisibility("iv_internal");
    setExternalUrl("");
    setMarkdownContent("");
    setSelectedFile(null);
    setAllowedEntityIds([]);
    setTaggedEntityIds([]);
    setError(null);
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
      const created = await readJson(
        await apiClient.api.iv.commons.$post({
          json: {
            title: trimmedTitle,
            docType,
            markdownContent,
            externalUrl: externalUrl.trim() || null,
            visibility,
            allowedEntityIds: visibility === "entity_restricted" ? allowedEntityIds : [],
            taggedEntityIds,
          },
        }),
        "Failed to create Learning Commons artifact",
      );

      let finalDoc = created.document;

      if (selectedFile) {
        const formData = new FormData();
        formData.append("file", selectedFile);
        const uploadRes = await fetch(`/api/iv/commons/${encodeURIComponent(created.document.slug)}/file`, {
          method: "POST",
          body: formData,
        });
        if (!uploadRes.ok) {
          const body = (await uploadRes.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error || "Artifact created, but file upload failed.");
        }
        const uploaded = (await uploadRes.json()) as { document: IVDocumentDetail };
        finalDoc = uploaded.document;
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
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setError(null);
      }}
    >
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
              <select
                id="commons-visibility"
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
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={submitting}>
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
