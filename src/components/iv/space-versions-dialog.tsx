"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History } from "lucide-react";
import { useState } from "react";

import { ivEntityDetailKey } from "@/app/iv/query-keys";
import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { LocalTime } from "@/components/local-time";
import { Button } from "@/components/ui/button";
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
import type { IVEntityDetail, IVEntityVersionSummary } from "@/lib/iv/types";
import { plural } from "@/lib/plural";
import { readJson } from "@/lib/read-json";

// Past versions of a fund's or venture's page, for its editors to go back to.
export function SpaceVersionsDialog({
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
        "Couldn't restore that version.",
      ),
    onSuccess: (res) => {
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ivEntityDetailKey(slug) });
      void queryClient.invalidateQueries({ queryKey: ["iv", "entity", slug, "versions"] });
      onRestored(res.entity);
    },
  });

  const versions: IVEntityVersionSummary[] = data?.versions ?? [];

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        restoreMutation.reset();
      }}
    >
      <DialogTrigger render={<Button variant="primary" size="sm" />}>
        <History className="h-4 w-4" />
        Version History
      </DialogTrigger>

      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Version History</DialogTitle>
          <DialogDescription>Snapshots are recorded whenever the text or the widget layout changes.</DialogDescription>
        </DialogHeader>

        <ErrorText boxed>{restoreMutation.error?.message}</ErrorText>

        {isPending ? (
          <HelperText>Loading version history…</HelperText>
        ) : isError ? (
          <ErrorText>Could not load version history.</ErrorText>
        ) : versions.length === 0 ? (
          <HelperText>No saved snapshots yet.</HelperText>
        ) : (
          <ul className="flex flex-col gap-3">
            {versions.map((v, idx) => (
              <Card as="li" tone="inset" key={v.id} className="flex flex-col gap-2">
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
                      {restoreMutation.isPending && restoreMutation.variables === v.id ? "Restoring…" : "Restore"}
                    </Button>
                  ) : null}
                </div>

                <HelperText size="xs">
                  {plural(v.widgets.length, "widget")}
                  {v.bodyMarkdown ? ` · ${v.bodyMarkdown.slice(0, 140)}${v.bodyMarkdown.length > 140 ? "…" : ""}` : ""}
                </HelperText>
              </Card>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
