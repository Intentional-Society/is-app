"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutList, MessageCircle, TreePine } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { LocalTime } from "@/components/local-time";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { WishComment } from "@/lib/api-types";

import { memberWishesQueryKey, wishCommentsQueryKey, wishReactionsQueryKey } from "../../wishes/query-keys";
import { WishingTree } from "../../wishes/wishing-tree";

const REACTIONS = [
  { key: "love", emoji: "❤️", label: "Love it!" },
  { key: "me_too", emoji: "🙌", label: "Me too!" },
  { key: "supportive", emoji: "🌟", label: "Supportive" },
  { key: "help", emoji: "🤝", label: "Let me help!" },
] as const;

type ReactionKey = (typeof REACTIONS)[number]["key"];

function WishReactions({ wishId, isOwnWish, onMutate }: { wishId: string; isOwnWish: boolean; onMutate?: () => void }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: wishReactionsQueryKey(wishId),
    queryFn: async () => {
      const res = await apiClient.api.wishes[":id"].reactions.$get({ param: { id: wishId } });
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (emoji: ReactionKey) => {
      const res = await apiClient.api.wishes[":id"].reactions.$post({
        param: { id: wishId },
        json: { emoji },
      });
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: wishReactionsQueryKey(wishId) });
      onMutate?.();
    },
  });

  const counts = (query.data?.counts ?? {}) as Record<string, number>;
  const mySet = new Set<ReactionKey>((query.data?.mine ?? []) as ReactionKey[]);

  return (
    <div className="flex flex-wrap items-center gap-1">
      {REACTIONS.map(({ key, emoji, label }) => {
        const count = counts[key] ?? 0;
        const active = mySet.has(key);
        return (
          <button
            key={key}
            type="button"
            disabled={isOwnWish || query.isPending || toggleMutation.isPending}
            onClick={() => !isOwnWish && !query.isPending && toggleMutation.mutate(key)}
            title={isOwnWish ? "Can't react to your own wish" : active ? `Remove "${label}"` : label}
            className={[
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors",
              active
                ? "border-black/40 bg-black/20 font-semibold dark:border-white/50 dark:bg-white/25"
                : "border-black/[0.08] bg-black/[0.03] dark:border-white/[0.1] dark:bg-white/[0.03]",
              isOwnWish || query.isPending
                ? "cursor-default opacity-50"
                : "cursor-pointer hover:border-black/20 hover:bg-black/[0.08] dark:hover:border-white/25 dark:hover:bg-white/[0.08]",
            ].join(" ")}
          >
            <span role="img" aria-label={label}>
              {emoji}
            </span>
            <span>{label}</span>
            {count > 0 && <span className="font-medium tabular-nums">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

function WishCommentsList({
  wishId,
  currentUserId,
  onCountChange,
  onMutate,
}: {
  wishId: string;
  currentUserId: string;
  onCountChange?: (count: number) => void;
  onMutate?: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");

  const query = useQuery({
    queryKey: wishCommentsQueryKey(wishId),
    queryFn: async () => {
      const res = await apiClient.api.wishes[":id"].comments.$get({ param: { id: wishId } });
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
  });

  const addMutation = useMutation({
    mutationFn: async (body: string) => {
      const res = await apiClient.api.wishes[":id"].comments.$post({
        param: { id: wishId },
        json: { body },
      });
      if (!res.ok) throw new Error("Couldn't post comment");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: wishCommentsQueryKey(wishId) });
      setDraft("");
      onMutate?.();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (commentId: string) => {
      const res = await apiClient.api.wishes[":id"].comments[":commentId"].$delete({
        param: { id: wishId, commentId },
      });
      if (!res.ok) throw new Error("Couldn't delete comment");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: wishCommentsQueryKey(wishId) });
      onMutate?.();
    },
  });

  const comments = query.data?.comments ?? [];

  useEffect(() => {
    if (!query.isPending) onCountChange?.(comments.length);
  }, [comments.length, query.isPending, onCountChange]);

  return (
    <div className="flex flex-col gap-3">
      {query.isPending && <p className="text-xs text-foreground/50">Loading…</p>}
      {comments.map((c: WishComment) => (
        <div key={c.id} className="flex flex-col gap-0.5">
          <div className="flex items-baseline gap-2">
            <Link href={`/members/${c.authorSlug ?? c.authorId}`} className="text-xs font-medium hover:underline">
              {c.authorDisplayName ?? "Member"}
            </Link>
            <span className="text-xs text-foreground/50">
              <LocalTime iso={c.createdAt as unknown as string} />
            </span>
            {c.authorId === currentUserId && (
              <button
                type="button"
                onClick={() => deleteMutation.mutate(c.id)}
                disabled={deleteMutation.isPending}
                className="ml-auto text-xs text-foreground/50 hover:text-destructive"
              >
                Delete
              </button>
            )}
          </div>
          <p className="text-sm">{c.body}</p>
        </div>
      ))}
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
    </div>
  );
}

const TANZAKU_PALETTES = [
  { bg: "bg-[#E2D9F5] dark:bg-[#403453]", text: "text-[#34333D] dark:text-[#E5D8FA]" }, // Lilac
  { bg: "bg-[#F9DFE6] dark:bg-[#50343F]", text: "text-[#34333D] dark:text-[#F5D6E2]" }, // Blush
  { bg: "bg-[#D8E4FA] dark:bg-[#303F5C]", text: "text-[#34333D] dark:text-[#D7E3FF]" }, // Periwinkle
  { bg: "bg-[#FBEDBE] dark:bg-[#50462D]", text: "text-[#34333D] dark:text-[#F7E6B3]" }, // Sunlight
  { bg: "bg-[#D7EDDF] dark:bg-[#2D473E]", text: "text-[#34333D] dark:text-[#D0EFDF]" }, // Mint
] as const;

function wishPalette(id: string): (typeof TANZAKU_PALETTES)[number] {
  let h = 0;
  for (const c of id) {
    h = (h * 31 + c.charCodeAt(0)) | 0;
  }
  return TANZAKU_PALETTES[Math.abs(h) % TANZAKU_PALETTES.length];
}

function WishDetailDialog({
  wishId,
  title,
  description,
  palette,
  currentUserId,
  isOwnWish,
  open,
  onClose,
  onMutate,
}: {
  wishId: string;
  title: string;
  description?: string | null;
  palette: { bg: string; text: string };
  currentUserId: string;
  isOwnWish: boolean;
  open: boolean;
  onClose: () => void;
  onMutate?: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="max-w-sm gap-0 overflow-hidden p-0 sm:max-w-md">
        {/* Ribbon */}
        <div
          className="absolute left-1/2 top-0 h-5 w-[2px] -translate-x-1/2 bg-amber-400/80 dark:bg-amber-500/60"
          aria-hidden="true"
        />
        <div
          className="absolute left-1/2 top-4 size-2.5 -translate-x-1/2 rounded-full border border-black/20 bg-background/90 shadow-sm dark:border-white/20"
          aria-hidden="true"
        />

        {/* Colored header */}
        <div className={`flex flex-col items-center gap-2 px-6 pb-5 pt-10 text-center ${palette.bg} ${palette.text}`}>
          <DialogTitle className={`font-serif text-xl font-medium leading-snug ${palette.text}`}>{title}</DialogTitle>
          {description && (
            <DialogDescription className={`text-sm leading-relaxed opacity-70 ${palette.text}`}>
              {description}
            </DialogDescription>
          )}
        </div>

        {/* Body: reactions + comments */}
        <div className="flex max-h-[55vh] flex-col gap-4 overflow-y-auto px-5 py-4">
          <WishReactions wishId={wishId} isOwnWish={isOwnWish} onMutate={onMutate} />
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <MessageCircle className="size-3.5" />
              <span>Comments</span>
            </div>
            <WishCommentsList wishId={wishId} currentUserId={currentUserId} onMutate={onMutate} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const fetchMemberWishes = async (profileId: string) => {
  const res = await apiClient.api.members[":id"].wishes.$get({ param: { id: profileId } });
  if (!res.ok) throw new Error("Couldn't load wishes");
  return res.json();
};

type MemberWish = {
  id: string;
  title: string;
  description?: string | null;
  reactionCount: number;
  commentCount: number;
  createdAt: unknown;
};

export function MemberWishesList({
  profileId,
  isOwnProfile,
  currentUserId,
}: {
  profileId: string;
  isOwnProfile: boolean;
  currentUserId: string;
}) {
  const queryClient = useQueryClient();
  const [viewMode, setViewMode] = useState<"tree" | "list">("tree");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: memberWishesQueryKey(profileId),
    queryFn: () => fetchMemberWishes(profileId),
  });

  if (query.isPending || query.isError) return <div id="wishes" />;

  const { wishes } = query.data;
  const selectedWish = wishes.find((w) => w.id === selectedId);

  return (
    <div id="wishes" className="flex w-full max-w-2xl flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 className="text-sm uppercase tracking-wide text-muted-foreground">Wishes</h2>
        <div className="flex items-center gap-2">
          {wishes.length > 0 && (
            <div className="flex overflow-hidden rounded border border-border">
              <button
                type="button"
                onClick={() => setViewMode("tree")}
                title="Tree view"
                className={[
                  "px-2 py-0.5 text-sm transition-colors",
                  viewMode === "tree" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                ].join(" ")}
              >
                <TreePine size={14} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                title="List view"
                className={[
                  "border-l border-border px-2 py-0.5 transition-colors",
                  viewMode === "list" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                ].join(" ")}
              >
                <LayoutList size={14} />
              </button>
            </div>
          )}
          {isOwnProfile && (
            <Link href="/wishes" className="text-xs text-muted-foreground underline hover:text-foreground">
              Manage
            </Link>
          )}
        </div>
      </div>

      {wishes.length === 0 ? (
        isOwnProfile ? (
          <p className="font-serif text-base">
            <span className="text-muted-foreground">No active wishes yet. </span>
            <Link href="/wishes" className="text-muted-foreground underline hover:text-foreground">
              Make one?
            </Link>
          </p>
        ) : (
          <p className="font-serif text-base text-muted-foreground">No wishes right now.</p>
        )
      ) : viewMode === "tree" ? (
        <WishingTree wishes={wishes} onWishClick={(item) => setSelectedId(item.id)} />
      ) : (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-10 pt-8 sm:grid-cols-4">
          {wishes.map((wish) => {
            const palette = wishPalette(wish.id);
            return (
              <MemberWishCard
                key={wish.id}
                wish={wish}
                palette={palette}
                currentUserId={currentUserId}
                isOwnProfile={isOwnProfile}
                profileId={profileId}
              />
            );
          })}
        </ul>
      )}

      {selectedWish && (
        <WishDetailDialog
          wishId={selectedWish.id}
          title={selectedWish.title}
          description={selectedWish.description}
          palette={wishPalette(selectedWish.id)}
          currentUserId={currentUserId}
          isOwnWish={isOwnProfile}
          open={true}
          onClose={() => setSelectedId(null)}
          onMutate={() => queryClient.invalidateQueries({ queryKey: memberWishesQueryKey(profileId) })}
        />
      )}
    </div>
  );
}

function MemberWishCard({
  wish,
  palette,
  currentUserId,
  isOwnProfile,
  profileId,
}: {
  wish: MemberWish;
  palette: { bg: string; text: string };
  currentUserId: string;
  isOwnProfile: boolean;
  profileId: string;
}) {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <>
      <li
        className={`relative flex cursor-pointer flex-col rounded-[6px] border border-[#D8D4DE] px-4 pb-4 pt-8 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_4px_16px_rgba(0,0,0,0.07)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring dark:border-[#494858] dark:hover:shadow-[0_4px_20px_rgba(0,0,0,0.25)] ${palette.bg}`}
        onClick={() => setDialogOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setDialogOpen(true);
          }
        }}
        aria-label={`${wish.title} — open details`}
      >
        <div
          className="absolute left-1/2 top-[-28px] h-10 w-[2px] -translate-x-1/2 bg-amber-400/80 dark:bg-amber-500/60"
          aria-hidden="true"
        />
        <div
          className="absolute left-1/2 top-[6px] size-3 -translate-x-1/2 rounded-full border border-black/20 bg-background/90 shadow-sm dark:border-white/20"
          aria-hidden="true"
        />
        <div className={`flex flex-1 flex-col items-center gap-3 pb-3 text-center ${palette.text}`}>
          <span className="font-serif text-lg font-medium leading-snug">{wish.title}</span>
          {wish.description && <span className="text-sm leading-relaxed opacity-70">{wish.description}</span>}
          <span className="mt-auto pt-2 text-xs opacity-50">
            <LocalTime iso={wish.createdAt as unknown as string} />
          </span>
        </div>
        <div className="flex items-center gap-1.5 border-t border-black/10 pt-2 text-xs text-foreground/50 dark:border-white/10">
          {wish.reactionCount > 0 || wish.commentCount > 0 ? (
            <>
              {wish.reactionCount > 0 && (
                <span>
                  {wish.reactionCount} reaction{wish.reactionCount !== 1 ? "s" : ""}
                </span>
              )}
              {wish.reactionCount > 0 && wish.commentCount > 0 && <span aria-hidden>·</span>}
              {wish.commentCount > 0 && (
                <span>
                  {wish.commentCount} comment{wish.commentCount !== 1 ? "s" : ""}
                </span>
              )}
            </>
          ) : (
            <span className="opacity-60">React or comment</span>
          )}
        </div>
      </li>

      <WishDetailDialog
        wishId={wish.id}
        title={wish.title}
        description={wish.description}
        palette={palette}
        currentUserId={currentUserId}
        isOwnWish={isOwnProfile}
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onMutate={() => queryClient.invalidateQueries({ queryKey: memberWishesQueryKey(profileId) })}
      />
    </>
  );
}
