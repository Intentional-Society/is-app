"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useState } from "react";

import { LocalTime } from "@/components/local-time";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import { memberHref } from "@/lib/member-href";
import { WISH_REACTIONS, type WishReactionKey } from "@/lib/wishes";

import { wishCommentsQueryKey, wishReactionsQueryKey } from "./query-keys";
import { WishHanger, WishStatusBadge, wishPalette } from "./wish-card";

// A wish opened from a card or the tree: its reactions and comments, and for
// the author's own wishes on /wishes, a `manageSlot` of edit/status controls.
// `onMutate` runs after a reaction or comment changes, so the opener can
// refresh the counts on its cards.

export function WishReactions({
  wishId,
  isOwnWish,
  onMutate,
}: {
  wishId: string;
  isOwnWish: boolean;
  onMutate?: () => void;
}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: wishReactionsQueryKey(wishId),
    queryFn: async () => {
      const res = await apiClient.api.wishes[":id"].reactions.$get({ param: { id: wishId } });
      if (!res.ok) throw new Error("Couldn't load reactions");
      return res.json();
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (emoji: WishReactionKey) => {
      const res = await apiClient.api.wishes[":id"].reactions.$post({ param: { id: wishId }, json: { emoji } });
      if (!res.ok) throw new Error("Couldn't save your reaction");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: wishReactionsQueryKey(wishId) });
      onMutate?.();
    },
  });

  const inactive = isOwnWish || query.isPending;
  const mine = new Set(query.data?.mine);

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1">
        {WISH_REACTIONS.map(({ key, emoji, label }) => {
          const count = query.data?.counts[key] ?? 0;
          const active = mine.has(key);
          return (
            <button
              key={key}
              type="button"
              disabled={inactive || toggleMutation.isPending}
              onClick={() => toggleMutation.mutate(key)}
              aria-pressed={active}
              title={isOwnWish ? "Can't react to your own wish" : active ? `Remove "${label}"` : label}
              className={[
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors",
                active
                  ? "border-black/40 bg-black/20 font-semibold dark:border-white/50 dark:bg-white/25"
                  : "border-black/[0.08] bg-black/[0.03] dark:border-white/[0.1] dark:bg-white/[0.03]",
                inactive
                  ? "cursor-default opacity-50"
                  : "cursor-pointer hover:border-black/20 hover:bg-black/[0.08] dark:hover:border-white/25 dark:hover:bg-white/[0.08]",
              ].join(" ")}
            >
              <span aria-hidden="true">{emoji}</span>
              <span>{label}</span>
              {count > 0 && <span className="font-medium tabular-nums">{count}</span>}
            </button>
          );
        })}
      </div>
      {toggleMutation.isError && (
        <p role="alert" className="text-xs text-destructive">
          {toggleMutation.error.message}
        </p>
      )}
    </div>
  );
}

export function WishComments({
  wishId,
  currentUserId,
  readOnly = false,
  onMutate,
}: {
  wishId: string;
  currentUserId: string;
  readOnly?: boolean;
  onMutate?: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");

  const query = useQuery({
    queryKey: wishCommentsQueryKey(wishId),
    queryFn: async () => {
      const res = await apiClient.api.wishes[":id"].comments.$get({ param: { id: wishId } });
      if (!res.ok) throw new Error("Couldn't load comments");
      return res.json();
    },
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: wishCommentsQueryKey(wishId) });
    onMutate?.();
  };

  const addMutation = useMutation({
    mutationFn: async (body: string) => {
      const res = await apiClient.api.wishes[":id"].comments.$post({ param: { id: wishId }, json: { body } });
      if (!res.ok) throw new Error("Couldn't post comment");
    },
    onSuccess: () => {
      setDraft("");
      refresh();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (commentId: string) => {
      const res = await apiClient.api.wishes[":id"].comments[":commentId"].$delete({
        param: { id: wishId, commentId },
      });
      if (!res.ok) throw new Error("Couldn't delete comment");
    },
    onSuccess: refresh,
  });

  return (
    <div className="flex flex-col gap-3">
      {query.isPending && <p className="text-xs text-foreground/50">Loading…</p>}
      {query.isError && (
        <p role="alert" className="text-xs text-destructive">
          {query.error.message}
        </p>
      )}
      {query.data?.comments.map((c) => (
        <div key={c.id} className="flex flex-col gap-0.5">
          <div className="flex items-baseline gap-2">
            <Link
              href={memberHref({ id: c.authorId, slug: c.authorSlug })}
              className="text-xs font-medium hover:underline"
            >
              {c.authorDisplayName ?? "Member"}
            </Link>
            <span className="text-xs text-foreground/50">
              <LocalTime iso={c.createdAt} />
            </span>
            {c.authorId === currentUserId && (
              <button
                type="button"
                onClick={() => deleteMutation.mutate(c.id)}
                disabled={deleteMutation.isPending}
                aria-label="Delete comment"
                className="ml-auto text-xs text-foreground/50 hover:text-destructive"
              >
                Delete
              </button>
            )}
          </div>
          <p className="whitespace-pre-line text-sm">{c.body}</p>
        </div>
      ))}
      {deleteMutation.isError && (
        <p role="alert" className="text-xs text-destructive">
          {deleteMutation.error.message}
        </p>
      )}
      {!readOnly && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim() && !addMutation.isPending) addMutation.mutate(draft.trim());
          }}
        >
          <Textarea
            aria-label="Comment"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Leave a comment…"
            rows={2}
            disabled={addMutation.isPending}
          />
          <div className="flex gap-2">
            <Button type="submit" variant="secondary" size="xs" disabled={!draft.trim() || addMutation.isPending}>
              {addMutation.isPending ? "Posting…" : "Post"}
            </Button>
          </div>
          {addMutation.isError && (
            <p role="alert" className="text-xs text-destructive">
              {addMutation.error.message}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

export function WishDetailDialog({
  wish,
  currentUserId,
  isOwnWish,
  open,
  onClose,
  manageSlot,
  onMutate,
}: {
  wish: { id: string; title: string; description?: string | null; status?: string };
  currentUserId: string;
  isOwnWish: boolean;
  open: boolean;
  onClose: () => void;
  manageSlot?: ReactNode;
  onMutate?: () => void;
}) {
  const palette = wishPalette(wish);
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="max-w-sm gap-0 overflow-hidden p-0 sm:max-w-md">
        <WishHanger ribbonClassName="top-0 h-5" holeClassName="top-4 size-2.5" />

        <div className={`flex flex-col items-center gap-2 px-6 pb-5 pt-10 text-center ${palette.bg} ${palette.text}`}>
          <DialogTitle className={`font-serif text-xl font-medium leading-snug ${palette.text}`}>
            {wish.title}
          </DialogTitle>
          {wish.description && (
            <DialogDescription className={`text-sm leading-relaxed opacity-70 ${palette.text}`}>
              {wish.description}
            </DialogDescription>
          )}
          <WishStatusBadge status={wish.status} className="mt-1" />
        </div>

        <div className="flex max-h-[55vh] flex-col gap-4 overflow-y-auto px-5 py-4">
          <WishReactions wishId={wish.id} isOwnWish={isOwnWish} onMutate={onMutate} />
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <MessageCircle className="size-3.5" />
              <span>Comments</span>
            </div>
            <WishComments
              wishId={wish.id}
              currentUserId={currentUserId}
              readOnly={wish.status !== undefined && wish.status !== "active"}
              onMutate={onMutate}
            />
          </div>
          {manageSlot && <div className="border-t border-border pt-3">{manageSlot}</div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
