import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { IVEntitySummary } from "@/lib/iv/types";

import { DocumentForm, NEW_DOCUMENT } from "./document-form";

export function UploadArtifactDialog({ entities }: { entities: IVEntitySummary[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Kept while the dialog is closed, so closing it by accident loses nothing.
  const [draft, setDraft] = useState(NEW_DOCUMENT);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="secondary" />}>Upload Artifact / New Note</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Upload Artifact / New Note</DialogTitle>
          <DialogDescription>
            Add a Markdown note, external link, or file attachment to the IV Learning Commons.
          </DialogDescription>
        </DialogHeader>
        <DocumentForm
          draft={draft}
          onChange={setDraft}
          spaces={entities}
          fileLabel="Attachment (optional, max 20 MB)"
          submitLabel="Save Artifact"
          onSaved={() => {
            setOpen(false);
            setDraft(NEW_DOCUMENT);
            router.refresh();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
