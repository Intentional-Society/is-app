import { useQueryClient } from "@tanstack/react-query";
import type { Dispatch, SetStateAction } from "react";

import { Field } from "@/components/field";
import { FormStatusLine } from "@/components/form-status-line";
import { AccessSelect } from "@/components/iv/access-select";
import { SpacePicker } from "@/components/iv/space-picker";
import { MarkdownEditor } from "@/components/markdown-editor";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { AccessAudience } from "@/lib/access";
import { apiClient } from "@/lib/api";
import { IV_DOCUMENT_TYPES, type IVDocumentDetail, type IVDocumentType, type IVEntitySummary } from "@/lib/iv/types";
import { trackedFetch } from "@/lib/pending-writes";
import { readJson } from "@/lib/read-json";
import { useFormStatus } from "@/lib/use-form-status";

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

export type DocumentDraft = {
  // The document being changed; null until a new one is first saved. If its file
  // then fails to upload, trying again updates it rather than making another.
  slug: string | null;
  title: string;
  docType: IVDocumentType;
  audience: AccessAudience | "custom";
  allowedEntityIds: string[];
  taggedEntityIds: string[];
  externalUrl: string;
  markdownContent: string;
  file: File | null;
};

export const NEW_DOCUMENT: DocumentDraft = {
  slug: null,
  title: "",
  docType: "note",
  audience: "program",
  allowedEntityIds: [],
  taggedEntityIds: [],
  externalUrl: "",
  markdownContent: "",
  file: null,
};

export const draftOf = (doc: IVDocumentDetail): DocumentDraft => ({
  slug: doc.slug,
  title: doc.title,
  docType: doc.docType,
  audience: doc.access.audience,
  allowedEntityIds: doc.access.entityIds,
  taggedEntityIds: doc.taggedEntityIds,
  externalUrl: doc.externalUrl ?? "",
  markdownContent: doc.markdownContent,
  file: null,
});

async function uploadFile(slug: string, file: File): Promise<IVDocumentDetail> {
  const body = new FormData();
  body.append("file", file);
  const res = await trackedFetch(`/api/iv/commons/${encodeURIComponent(slug)}/file`, { method: "POST", body });
  const answer = (await res.json().catch(() => null)) as { document?: IVDocumentDetail; error?: string } | null;
  if (!res.ok || !answer?.document) throw new Error(answer?.error || "The document is saved, but its file isn't.");
  return answer.document;
}

// Creates or edits a Learning Commons document. The dialog around it holds the
// draft.
export function DocumentForm({
  draft,
  onChange,
  spaces,
  fileLabel,
  submitLabel,
  onSaved,
}: {
  draft: DocumentDraft;
  onChange: Dispatch<SetStateAction<DocumentDraft>>;
  spaces: IVEntitySummary[];
  fileLabel: string;
  submitLabel: string;
  onSaved: (doc: IVDocumentDetail) => void;
}) {
  const queryClient = useQueryClient();
  const { status, submitting, run } = useFormStatus();
  const set = (change: Partial<DocumentDraft>) => onChange((prev) => ({ ...prev, ...change }));

  const save = async (): Promise<IVDocumentDetail> => {
    const { slug, audience, allowedEntityIds, file } = draft;
    if (!draft.title.trim()) throw new Error("Please provide a title.");
    if (file && file.size > MAX_UPLOAD_BYTES) throw new Error("Selected file exceeds the 20 MB limit.");

    if (audience === "entities" && allowedEntityIds.length === 0) {
      throw new Error("Choose at least one space that can see this, or another visibility.");
    }

    const json = {
      title: draft.title.trim(),
      docType: draft.docType,
      markdownContent: draft.markdownContent,
      externalUrl: draft.externalUrl.trim() || null,
      taggedEntityIds: draft.taggedEntityIds,
      ...(audience === "custom"
        ? {}
        : { access: { audience, ...(audience === "entities" ? { entityIds: allowedEntityIds } : {}) } }),
    };
    const commons = apiClient.api.iv.commons;
    const { document } = await readJson(
      await (slug ? commons[":slug"].$patch({ param: { slug }, json }) : commons.$post({ json })),
      "Couldn't save the document.",
    );
    if (!file) return document;
    set({ slug: document.slug });
    return uploadFile(document.slug, file);
  };

  const submit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    await run(async () => onSaved(await save()));
    // Last, since an upload changes the document too. It may be saved even when
    // that failed.
    void queryClient.invalidateQueries({ queryKey: ["iv", "commons"] });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Title" htmlFor="commons-title">
        <Input
          id="commons-title"
          value={draft.title}
          onChange={(e) => set({ title: e.target.value })}
          placeholder="e.g. Q3 Portfolio Retrospective"
          maxLength={200}
          required
        />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type" htmlFor="commons-doctype">
          <Select id="commons-doctype" value={draft.docType} onValueChange={(docType) => set({ docType })}>
            {IV_DOCUMENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {DOCUMENT_TYPE_LABELS[type]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Visibility" htmlFor="commons-visibility">
          <AccessSelect
            id="commons-visibility"
            value={draft.audience}
            onChange={(audience) => set({ audience })}
            entitiesLabel="Members of chosen spaces"
          />
        </Field>
      </div>

      {draft.audience === "entities" && (
        <SpacePicker
          legend="Allowed Funds & Ventures (members of selected spaces can view)"
          spaces={spaces}
          selectedIds={draft.allowedEntityIds}
          onChange={(allowedEntityIds) => set({ allowedEntityIds })}
        />
      )}

      {spaces.length > 0 && (
        <SpacePicker
          legend="Tag Funds & Ventures (optional)"
          spaces={spaces}
          selectedIds={draft.taggedEntityIds}
          onChange={(taggedEntityIds) => set({ taggedEntityIds })}
        />
      )}

      <Field label="External URL (optional)" htmlFor="commons-external-url">
        <Input
          id="commons-external-url"
          type="url"
          value={draft.externalUrl}
          onChange={(e) => set({ externalUrl: e.target.value })}
          placeholder="https://..."
        />
      </Field>

      <Field
        label={fileLabel}
        htmlFor="commons-file"
        hint={
          <>
            Uploading a <code>.md</code> or <code>.txt</code> file automatically fills the Markdown body if left empty.
          </>
        }
      >
        <Input id="commons-file" type="file" onChange={(e) => set({ file: e.target.files?.[0] ?? null })} />
      </Field>

      <Field label="Markdown Content">
        <MarkdownEditor
          value={draft.markdownContent}
          onChange={(markdownContent) => set({ markdownContent })}
          ariaLabel="Markdown Content"
          placeholder="Write notes, meeting minutes, or a learning story..."
        />
      </Field>

      <FormStatusLine status={status} />

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="ghost" disabled={submitting} />}>Cancel</DialogClose>
        <Button type="submit" variant="secondary" disabled={submitting}>
          {submitting ? "Saving…" : submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
