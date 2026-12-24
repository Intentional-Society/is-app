"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History } from "lucide-react";
import { useState } from "react";

import { ivEntityDetailKey } from "@/app/iv/query-keys";
import { LocalTime } from "@/components/local-time";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { apiClient } from "@/lib/api";
import type { IVEntityDetail, IVEntityVersionSummary } from "@/lib/iv/types";
import { plural } from "@/lib/plural";
import { readJson } from "@/lib/read-json";

export function FundVersionsDialog({
  slug,
  canEdit,
  onRestored,
}: {
  slug: string;
  canEdit: boolean;
  onRestored: (entity: IVEntityDetail) => void;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const { data, isPending, isError } = useQuery({
    queryKey: ["iv", "entity", slug, "versions"],
    enabled: open,
    queryFn: async () =>
      readJson(await apiClient.api.iv.entities[":slug"].versions.$get({ param: { slug } }), "iv/entity/versions"),
  });

  const restoreMutation = useMutation({
    mutationFn: async (versionId: string) =>
      readJson(
        await apiClient.api.iv.entities[":slug"].versions[":versionId"].restore.$post({
          param: { slug, versionId },
        }),
        "iv/entity/restore",
      ),
    onSuccess: (res) => {
      setRestoreError(null);
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ivEntityDetailKey(slug) });
      void queryClient.invalidateQueries({ queryKey: ["iv", "entity", slug, "versions"] });
      onRestored(res.entity);
    },
    onError: (err) => {
      setRestoreError(err instanceof Error ? err.message : "Could not restore version");
    },
  });

  const versions: IVEntityVersionSummary[] = data?.versions ?? [];

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setRestoreError(null);
      }}
    >
      <DialogTrigger render={<Button variant="primary" size="sm" />}>
        <History className="h-4 w-4" />
        Version History
      </DialogTrigger>

      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Fund Version History</DialogTitle>
          <DialogDescription>
            Snapshots are recorded whenever the charter Markdown or widget layout changes.
          </DialogDescription>
        </DialogHeader>

        {restoreError ? (
          <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {restoreError}
          </p>
        ) : null}

        {isPending ? (
          <p className="text-sm text-muted-foreground">Loading version history…</p>
        ) : isError ? (
          <p className="text-sm text-destructive">Could not load version history.</p>
        ) : versions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No saved snapshots yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {versions.map((v, idx) => (
              <li key={v.id} className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      {idx === 0 ? "Latest snapshot" : `Snapshot #${versions.length - idx}`}
                    </span>
                    <span>·</span>
                    <LocalTime iso={v.createdAt} withTime />
                    <span>·</span>
                    <span>{v.editedBy?.displayName ?? "IS Member"}</span>
                  </div>

                  {canEdit && idx > 0 ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      disabled={restoreMutation.isPending}
                      onClick={() => restoreMutation.mutate(v.id)}
                    >
                      {restoreMutation.isPending ? "Restoring…" : "Restore"}
                    </Button>
                  ) : null}
                </div>

                <p className="text-xs text-muted-foreground">
                  {plural(v.widgets.length, "widget")}
                  {v.bodyMarkdown ? ` · ${v.bodyMarkdown.slice(0, 140)}${v.bodyMarkdown.length > 140 ? "…" : ""}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
