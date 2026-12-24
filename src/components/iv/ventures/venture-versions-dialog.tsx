"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History } from "lucide-react";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { LocalTime } from "@/components/local-time";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { apiClient } from "@/lib/api";
import type { IVEntityDetail, IVEntityVersionSummary } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";

export function VentureVersionsDialog({
  slug,
  onRestored,
}: {
  slug: string;
  onRestored: (entity: IVEntityDetail) => void;
}) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const versionsKey = ["iv", "entity", slug, "versions"] as const;

  const { data, isPending, isError } = useQuery({
    queryKey: versionsKey,
    enabled: open,
    queryFn: async () =>
      readJson(await apiClient.api.iv.entities[":slug"].versions.$get({ param: { slug } }), "iv/entities/versions"),
  });

  const restoreMutation = useMutation({
    mutationFn: async (versionId: string) =>
      readJson(
        await apiClient.api.iv.entities[":slug"].versions[":versionId"].restore.$post({
          param: { slug, versionId },
        }),
        "iv/entities/restore",
      ),
    onSuccess: (res) => {
      onRestored(res.entity);
      void queryClient.invalidateQueries({ queryKey: versionsKey });
      setOpen(false);
    },
  });

  const versions: IVEntityVersionSummary[] = data?.versions ?? [];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button type="button" variant="primary" size="sm">
            <History className="h-3.5 w-3.5" />
            Version History
          </Button>
        }
      />
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Version History</DialogTitle>
          <DialogDescription>
            Snapshots are recorded whenever the venture narrative or widget configuration changes.
          </DialogDescription>
        </DialogHeader>

        {isPending ? (
          <HelperText className="py-4">Loading version snapshots…</HelperText>
        ) : isError ? (
          <ErrorText className="py-4">Could not load version history.</ErrorText>
        ) : versions.length === 0 ? (
          <HelperText className="py-4">No version snapshots recorded yet.</HelperText>
        ) : (
          <ul className="flex flex-col gap-3 py-1">
            {versions.map((version, index) => (
              <Card as="li" tone="inset" key={version.id} className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs font-semibold">
                      <LocalTime iso={version.createdAt} withTime />
                      {index === 0 ? " (Latest)" : ""}
                    </span>
                    <HelperText as="span" size="xs">
                      Edited by {version.editedBy?.displayName ?? "IV Member"} · {version.widgets.length} widgets
                    </HelperText>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    size="xs"
                    disabled={restoreMutation.isPending}
                    onClick={() => restoreMutation.mutate(version.id)}
                  >
                    {restoreMutation.isPending && restoreMutation.variables === version.id ? "Restoring…" : "Restore"}
                  </Button>
                </div>
                {version.bodyMarkdown ? (
                  <p className="line-clamp-3 whitespace-pre-wrap rounded border border-border/60 bg-card p-2 text-xs text-muted-foreground">
                    {version.bodyMarkdown}
                  </p>
                ) : (
                  <p className="text-xs italic text-muted-foreground">Empty narrative body</p>
                )}
              </Card>
            ))}
          </ul>
        )}

        {restoreMutation.isError ? (
          <ErrorText>
            {restoreMutation.error instanceof Error ? restoreMutation.error.message : "Failed to restore version."}
          </ErrorText>
        ) : null}

        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}
