"use client";

import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { Wish } from "@/lib/api-types";
import { WISH_ACTIVE_LIMIT, type WishStatus } from "@/lib/wishes";

import { wishesQueryKey, wishMutationKey } from "./query-keys";

// A wish with a status change or delete still running; its dialog stays shut,
// so the request can't be sent twice. The dialog's own controls can't see it
// once a close has unmounted them.
export const isWishBusy = (queryClient: QueryClient, wishId: string) =>
  queryClient.isMutating({ mutationKey: wishMutationKey(wishId) }) > 0;

// The author's controls in a wish's dialog: edit, the status changes the
// wish's status allows, and delete. It lives inside the dialog, so closing
// the dialog resets it. onStatusStart and onStatusError bracket an archive
// or fulfil of an active wish, for a card that animates out of the active
// list while the request runs. A past wish stays in its list, so it doesn't
// animate.
export function WishManagePanel({
  wish,
  onStatusStart,
  onStatusError,
  onStatusChanged,
  onDeleted,
}: {
  wish: Wish;
  onStatusStart?: (status: WishStatus) => void;
  onStatusError?: () => void;
  onStatusChanged: () => void;
  onDeleted: () => void;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);

  const statusMutation = useMutation({
    mutationKey: wishMutationKey(wish.id),
    mutationFn: async (status: WishStatus) => {
      const res = await apiClient.api.wishes[":id"].$patch({ param: { id: wish.id }, json: { status } });
      if (!res.ok) {
        if (res.status === 422 && status === "active") {
          throw new Error(
            `You've reached the ${WISH_ACTIVE_LIMIT}-wish limit. Fulfil or archive another wish to reopen this one.`,
          );
        }
        throw new Error("Couldn't update wish");
      }
    },
    onSuccess: () => {
      onStatusChanged();
      return queryClient.invalidateQueries({ queryKey: wishesQueryKey() });
    },
    onError: () => onStatusError?.(),
  });

  const deleteMutation = useMutation({
    mutationKey: wishMutationKey(wish.id),
    mutationFn: async () => {
      const res = await apiClient.api.wishes[":id"].$delete({ param: { id: wish.id } });
      if (!res.ok) throw new Error("Couldn't delete wish");
    },
    onSuccess: () => {
      onDeleted();
      return queryClient.invalidateQueries({ queryKey: wishesQueryKey() });
    },
  });

  if (editing) return <EditWishForm wish={wish} onDone={() => setEditing(false)} />;

  const busy = statusMutation.isPending || deleteMutation.isPending;
  const setStatus = (status: WishStatus) => {
    if (wish.status === "active" && status !== "active") onStatusStart?.(status);
    statusMutation.mutate(status);
  };
  const statusButton = (status: WishStatus, label: string) => (
    <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={() => setStatus(status)}>
      {statusMutation.isPending && statusMutation.variables === status ? "Saving…" : label}
    </Button>
  );

  return (
    <div className="flex flex-wrap gap-1.5">
      {wish.status === "active" ? (
        <>
          <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={() => setEditing(true)}>
            Edit
          </Button>
          {statusButton("fulfilled", "Fulfill")}
          {statusButton("archived", "Archive")}
        </>
      ) : (
        <>
          {statusButton("active", wish.status === "fulfilled" ? "Unfulfill" : "Reopen")}
          {wish.status === "archived" && statusButton("fulfilled", "Fulfill")}
        </>
      )}
      <DeleteButton disabled={busy} onConfirm={() => deleteMutation.mutate()} isPending={deleteMutation.isPending} />
      <ErrorText className="w-full">{statusMutation.error?.message ?? deleteMutation.error?.message}</ErrorText>
    </div>
  );
}

function DeleteButton({
  disabled,
  onConfirm,
  isPending,
}: {
  disabled: boolean;
  onConfirm: () => void;
  isPending: boolean;
}) {
  return (
    <Dialog>
      <DialogTrigger render={<Button type="button" variant="destructive" size="xs" disabled={disabled} />}>
        {isPending ? "Deleting…" : "Delete"}
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Delete this wish?</DialogTitle>
          <DialogDescription>
            Consider archiving instead — deleted wishes are gone for good. Archive keeps a record of what you&apos;ve
            wished for.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
          <DialogClose render={<Button variant="destructive" onClick={onConfirm} />}>Delete anyway</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditWishForm({ wish, onDone }: { wish: Wish; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(wish.title);
  const [description, setDescription] = useState(wish.description ?? "");

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.api.wishes[":id"].$patch({
        param: { id: wish.id },
        json: { title: title.trim(), description: description.trim() || null },
      });
      if (!res.ok) throw new Error("Couldn't save wish");
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: wishesQueryKey() });
      onDone();
    },
  });

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim() && !saveMutation.isPending) saveMutation.mutate();
      }}
    >
      <Input
        aria-label="Wish title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        disabled={saveMutation.isPending}
        autoFocus
      />
      <Textarea
        aria-label="Wish description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={3}
        disabled={saveMutation.isPending}
        placeholder="Description (optional)"
      />
      <div className="flex items-center gap-2">
        <Button type="submit" variant="secondary" size="xs" disabled={!title.trim() || saveMutation.isPending}>
          {saveMutation.isPending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="ghost" size="xs" disabled={saveMutation.isPending} onClick={onDone}>
          Cancel
        </Button>
      </div>
      <ErrorText>{saveMutation.error?.message}</ErrorText>
    </form>
  );
}
