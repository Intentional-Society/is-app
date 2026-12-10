"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutList, MessageCircle, Shuffle, TreePine } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useState } from "react";

import { LocalTime } from "@/components/local-time";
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
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { DiscoverWish, Wish, WishComment } from "@/lib/api-types";

import {
  discoverWishesQueryKey,
  HYDRATED_STALE_TIME,
  wishCommentsQueryKey,
  wishesQueryKey,
  wishReactionsQueryKey,
} from "./query-keys";
import { WISH_POSITIONS, WishingTree } from "./wishing-tree";

// Fixed reaction set.
const REACTIONS = [
  { key: "love", emoji: "❤️", label: "Love it!" },
  { key: "me_too", emoji: "🙌", label: "Me too!" },
  { key: "supportive", emoji: "🌟", label: "Supportive" },
  { key: "help", emoji: "🤝", label: "Let me help!" },
] as const;

type ReactionKey = (typeof REACTIONS)[number]["key"];

// Emerge animation helper — staggered per element index.
const emerge = (i: number): CSSProperties => ({
  animation: `wish-emerge 0.9s ease-out both`,
  animationDelay: `${150 + i * 120}ms`,
});

// ─── Shared interactions ──────────────────────────────────────────────────────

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
  readOnly,
}: {
  wishId: string;
  currentUserId: string;
  onCountChange?: (count: number) => void;
  onMutate?: () => void;
  readOnly?: boolean;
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

// ─── Wishing card colors ──────────────────────────────────────────────────────
const TANZAKU_PALETTES = [
  { bg: "bg-[#E2D9F5] dark:bg-[#403453]", text: "text-[#34333D] dark:text-[#E5D8FA]" }, // Lilac
  { bg: "bg-[#F9DFE6] dark:bg-[#50343F]", text: "text-[#34333D] dark:text-[#F5D6E2]" }, // Blush
  { bg: "bg-[#D8E4FA] dark:bg-[#303F5C]", text: "text-[#34333D] dark:text-[#D7E3FF]" }, // Periwinkle
  { bg: "bg-[#FBEDBE] dark:bg-[#50462D]", text: "text-[#34333D] dark:text-[#F7E6B3]" }, // Sunlight
  { bg: "bg-[#D7EDDF] dark:bg-[#2D473E]", text: "text-[#34333D] dark:text-[#D0EFDF]" }, // Mint
] as const;

type TanzakuPalette = (typeof TANZAKU_PALETTES)[number] | { bg: string; text: string };

function wishPalette(id: string): (typeof TANZAKU_PALETTES)[number] {
  let h = 0;
  for (const c of id) {
    h = (h * 31 + c.charCodeAt(0)) | 0;
  }
  return TANZAKU_PALETTES[Math.abs(h) % TANZAKU_PALETTES.length];
}

// ─── Wish detail dialog ───────────────────────────────────────────────────────

function WishDetailDialog({
  wishId,
  title,
  description,
  status,
  palette,
  currentUserId,
  isOwnWish,
  open,
  onClose,
  manageSlot,
  onMutate,
}: {
  wishId: string;
  title: string;
  description?: string | null;
  status?: string;
  palette: TanzakuPalette;
  currentUserId: string;
  isOwnWish: boolean;
  open: boolean;
  onClose: () => void;
  manageSlot?: ReactNode;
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
          {status === "fulfilled" && (
            <span className="mt-1 inline-flex items-center rounded-full bg-emerald-200/70 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
              Fulfilled ✓
            </span>
          )}
          {status === "archived" && (
            <span className="mt-1 inline-flex items-center rounded-full bg-black/10 px-2 py-0.5 text-xs font-medium text-muted-foreground dark:bg-white/10">
              Archived
            </span>
          )}
        </div>

        {/* Body: reactions + comments + manage */}
        <div className="flex max-h-[55vh] flex-col gap-4 overflow-y-auto px-5 py-4">
          <WishReactions wishId={wishId} isOwnWish={isOwnWish} onMutate={onMutate} />
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <MessageCircle className="size-3.5" />
              <span>Comments</span>
            </div>
            <WishCommentsList
              wishId={wishId}
              currentUserId={currentUserId}
              onMutate={onMutate}
              readOnly={status !== undefined && status !== "active"}
            />
          </div>
          {manageSlot && <div className="border-t border-border pt-3">{manageSlot}</div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── My wishes ───────────────────────────────────────────────────────────────

const fetchWishes = async () => {
  const res = await apiClient.api.wishes.$get();
  if (!res.ok) throw new Error("Couldn't load wishes");
  return res.json();
};

export function WishesContent({ currentUserId }: { currentUserId: string }) {
  const query = useQuery({
    queryKey: wishesQueryKey(),
    queryFn: fetchWishes,
    staleTime: HYDRATED_STALE_TIME,
  });

  const [showCreate, setShowCreate] = useState(false);
  const [recentWishId, setRecentWishId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"tree" | "list">("tree");

  const wishes = query.data?.wishes ?? [];
  const currentWishes = wishes.filter((w) => w.status === "active");
  const pastWishes = wishes.filter((w) => w.status !== "active");
  const activeCount = currentWishes.length;
  const atLimit = !query.isPending && activeCount >= 30;
  const nearLimit = !query.isPending && activeCount >= 25 && !atLimit;

  const handleNewWish = (id: string) => {
    setShowCreate(false);
    setRecentWishId(id);
    setTimeout(() => setRecentWishId(null), 900);
  };

  const handleStatusChange = (id: string) => {
    setRecentWishId(id);
    setTimeout(() => setRecentWishId(null), 900);
  };

  return (
    <div className="flex w-full flex-col gap-8">
      {/* ── Wishing tree section — continuous background ───────────────────── */}
      <section
        className="w-full px-4 pb-6 pt-8 text-center [transition:background_500ms,color_500ms] bg-[#f8f8ef] dark:bg-[#172820]"
        aria-label="The Wishing Tree"
      >
        {/* Heading row: title + ? popover + view toggle */}
        <div className="relative mb-3 mt-2 flex items-start justify-center">
          <div className="flex items-center gap-2">
            <h1 className="font-serif text-2xl font-normal text-[#415b49] dark:text-[#dbe8d6]" style={emerge(0)}>
              The Wishing Tree
            </h1>
            <Popover>
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    className="mt-2.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-[#89958a]/35 text-[8px] font-medium text-[#89958a]/65 transition-colors hover:border-[#89958a]/65 hover:text-[#89958a] dark:border-[#9fb3a0]/35 dark:text-[#9fb3a0]/55 dark:hover:border-[#9fb3a0]/65 dark:hover:text-[#9fb3a0]"
                  />
                }
              >
                ?
              </PopoverTrigger>
              <PopoverContent side="bottom" className="w-80">
                <PopoverHeader>
                  <PopoverTitle>What is a wish?</PopoverTitle>
                </PopoverHeader>
                <PopoverDescription>
                  A wish is a pull towards an outcome — a desire for things to be a certain way. It&apos;s the felt
                  sense of wanting something to exist: for yourself, your relationships, or the world.
                </PopoverDescription>
              </PopoverContent>
            </Popover>
          </div>

          {/* View toggle — absolute right so it doesn't shift the heading */}
          <div className="absolute right-0 top-1 flex overflow-hidden rounded border border-[#3d4f39]/20 dark:border-[#b8cdb0]/20">
            <button
              type="button"
              onClick={() => setViewMode("tree")}
              title="Tree view"
              className={[
                "px-2 py-1.5 transition-colors",
                viewMode === "tree"
                  ? "bg-[#3d4f39]/10 text-[#3d4f39] dark:bg-[#b8cdb0]/10 dark:text-[#b8cdb0]"
                  : "text-[#3d4f39]/45 hover:text-[#3d4f39]/70 dark:text-[#b8cdb0]/45 dark:hover:text-[#b8cdb0]/70",
              ].join(" ")}
            >
              <TreePine className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              title="List view"
              className={[
                "border-l border-[#3d4f39]/20 px-2 py-1.5 transition-colors dark:border-[#b8cdb0]/20",
                viewMode === "list"
                  ? "bg-[#3d4f39]/10 text-[#3d4f39] dark:bg-[#b8cdb0]/10 dark:text-[#b8cdb0]"
                  : "text-[#3d4f39]/45 hover:text-[#3d4f39]/70 dark:text-[#b8cdb0]/45 dark:hover:text-[#b8cdb0]/70",
              ].join(" ")}
            >
              <LayoutList className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Subtitle */}
        <p className="mb-1 font-serif text-xs leading-relaxed text-[#89958a] dark:text-[#9fb3a0]" style={emerge(1)}>
          A little space for what could be.
          <br />
          May our wishes grow together.
        </p>

        {/* Tree or list */}
        {query.isPending ? (
          <div className="flex h-[300px] items-center justify-center">
            <p className="text-sm text-[#89958a] dark:text-[#9fb3a0]">Loading…</p>
          </div>
        ) : query.isError ? (
          <p role="alert" className="py-8 text-sm text-destructive">
            Couldn&apos;t load your wishes.
          </p>
        ) : viewMode === "tree" ? (
          <div style={emerge(3)}>
            <WishTree wishes={currentWishes} currentUserId={currentUserId} onStatusChange={handleStatusChange} bare />
          </div>
        ) : currentWishes.length === 0 ? (
          <p className="py-8 text-sm text-[#89958a] dark:text-[#9fb3a0]">No wishes yet. Make one!</p>
        ) : (
          <ul className="mx-auto mt-4 grid w-full max-w-2xl grid-cols-2 gap-x-3 gap-y-10 pt-4 text-left lg:grid-cols-4">
            {currentWishes.map((wish, i) => (
              <WishItem
                key={wish.id}
                wish={wish}
                currentUserId={currentUserId}
                isRecent={wish.id === recentWishId}
                index={i}
                onStatusChange={handleStatusChange}
              />
            ))}
          </ul>
        )}

        {/* Create form — appears inline below the tree/list */}
        {showCreate && (
          <div className="mx-auto mt-4 w-full max-w-lg text-left">
            <CreateWishForm onDone={handleNewWish} />
          </div>
        )}

        {/* Make a wish button / limit message */}
        <div className="flex flex-wrap items-center justify-center gap-2.5 px-3 py-2 pb-3" style={emerge(2)}>
          {atLimit ? (
            <div className="max-w-sm rounded-lg border border-amber-300 bg-amber-50/60 px-6 py-5 text-left text-sm dark:border-amber-700 dark:bg-amber-950/20">
              <p className="font-medium text-amber-900 dark:text-amber-200">Your tree is full for now.</p>
              <p className="mt-1 text-amber-800 dark:text-amber-300">
                Tend to what&apos;s already here — fulfil a wish, let one go, or simply sit with what you&apos;re
                carrying before adding more.
              </p>
            </div>
          ) : (
            <Button
              type="button"
              variant="primary"
              className="rounded-full px-5 text-xs"
              onClick={() => setShowCreate((v) => !v)}
              disabled={query.isPending}
            >
              ＋ Make a wish
            </Button>
          )}
        </div>

        {nearLimit && (
          <p className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-amber-300/70 bg-amber-50/80 px-3 py-1 text-xs font-medium text-amber-800 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-300">
            ✦ Room for {30 - activeCount} more wish{30 - activeCount !== 1 ? "es" : ""}
          </p>
        )}

        {/* Wish count */}
        {!query.isPending && !query.isError && (
          <p className="text-xs text-[#89958a] dark:text-[#9fb3a0]">
            {activeCount} wish{activeCount !== 1 ? "es" : ""} · growing together
          </p>
        )}
      </section>

      {/* ── Past / fulfilled wishes — below the section ──────────────────── */}
      {!query.isPending && !query.isError && pastWishes.length > 0 && (
        <section className="flex flex-col gap-4" aria-labelledby="past-wishes-heading">
          <h2 id="past-wishes-heading" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Past / Fulfilled Wishes
          </h2>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-10 pt-8 lg:grid-cols-4">
            {pastWishes.map((wish, i) => (
              <WishItem
                key={wish.id}
                wish={wish}
                currentUserId={currentUserId}
                isRecent={wish.id === recentWishId}
                index={i}
                onStatusChange={handleStatusChange}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function CreateWishForm({ onDone }: { onDone: (newWishId: string) => void }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.api.wishes.$post({
        json: { title: title.trim(), description: description.trim() || null },
      });
      if (!res.ok) {
        if (res.status === 422) {
          throw new Error("You've reached the 30-wish limit. Fulfil or archive a wish to make room.");
        }
        throw new Error("Couldn't create wish");
      }
      return res.json();
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: wishesQueryKey() });
      onDone(data.wish.id);
    },
  });

  return (
    <form
      className="mb-8 flex flex-col gap-3 rounded-xl border border-border bg-muted/20 p-5 shadow-sm"
      style={{ animation: "wish-in 0.4s ease-out both" }}
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim() && !createMutation.isPending) createMutation.mutate();
      }}
    >
      <h3 className="text-sm font-semibold">New Wish</h3>
      <div className="flex flex-col gap-1">
        <Label htmlFor="wish-title">Title</Label>
        <Input
          id="wish-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What do you wish for?"
          disabled={createMutation.isPending}
          autoFocus
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="wish-description">
          Description <span className="text-muted-foreground">(optional)</span>
        </Label>
        <Textarea
          id="wish-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="What is this wish about? How could others help?"
          rows={3}
          disabled={createMutation.isPending}
        />
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" variant="secondary" disabled={!title.trim() || createMutation.isPending}>
          {createMutation.isPending ? "Saving…" : "Save wish"}
        </Button>
        <Button type="button" variant="ghost" disabled={createMutation.isPending} onClick={() => onDone("")}>
          Cancel
        </Button>
      </div>
      {createMutation.isError && (
        <p role="alert" className="text-sm text-destructive">
          {createMutation.error.message}
        </p>
      )}
    </form>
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

function WishItem({
  wish,
  currentUserId,
  isRecent,
  onStatusChange,
  index = 0,
}: {
  wish: Wish;
  currentUserId: string;
  isRecent: boolean;
  onStatusChange: (id: string) => void;
  index?: number;
}) {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leavingReason, setLeavingReason] = useState<"default" | "fulfilled">("default");

  const triggerStatus = (status: "active" | "archived" | "fulfilled") => {
    if (status === "active") {
      // Reopen: mutate with dialog open so errors (e.g. 422 limit) are visible
      statusMutation.mutate(status);
      return;
    }
    // Archive/Fulfill: start animation and mutation simultaneously.
    // Dialog stays open so any error is visible.
    setLeavingReason(status === "fulfilled" ? "fulfilled" : "default");
    setLeaving(true);
    statusMutation.mutate(status);
  };

  const statusMutation = useMutation({
    mutationFn: async (status: "active" | "archived" | "fulfilled") => {
      const res = await apiClient.api.wishes[":id"].$patch({
        param: { id: wish.id },
        json: { status },
      });
      if (!res.ok) {
        if (res.status === 422 && status === "active") {
          throw new Error("You've reached the 30-wish limit. Fulfil or archive another wish to reopen this one.");
        }
        throw new Error("Couldn't update wish");
      }
    },
    onSuccess: () => {
      setDialogOpen(false);
      // Don't reset `leaving` here — the card is about to unmount via query
      // invalidation. Resetting it causes a pop-back before the list refetches.
      onStatusChange(wish.id);
      return queryClient.invalidateQueries({ queryKey: wishesQueryKey() });
    },
    onError: () => {
      // Cancel the leave animation so the error message in the dialog is visible.
      setLeaving(false);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.api.wishes[":id"].$delete({ param: { id: wish.id } });
      if (!res.ok) throw new Error("Couldn't delete wish");
    },
    onSuccess: () => {
      setDialogOpen(false);
      return queryClient.invalidateQueries({ queryKey: wishesQueryKey() });
    },
  });

  const busy = statusMutation.isPending || deleteMutation.isPending;
  const reopenLabel = wish.status === "fulfilled" ? "Unfulfill" : "Reopen";

  const palette: TanzakuPalette =
    wish.status === "archived"
      ? { bg: "bg-[oklch(0.93_0.004_250)] dark:bg-[oklch(0.32_0.012_80)]", text: "text-foreground" }
      : wishPalette(wish.id);

  const animStyle: CSSProperties = leaving
    ? {
        animation: leavingReason === "fulfilled" ? "wish-fulfill 0.5s ease-out both" : "wish-out 0.28s ease-out both",
      }
    : isRecent
      ? { animation: "wish-in 0.5s ease-out both" }
      : emerge(index);

  const manageSlot = editing ? (
    <EditWishForm wish={wish} onDone={() => setEditing(false)} />
  ) : (
    <div className="flex flex-wrap gap-1.5">
      {wish.status === "active" ? (
        <>
          <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={() => triggerStatus("fulfilled")}>
            {statusMutation.variables === "fulfilled" && statusMutation.isPending ? "Saving…" : "Fulfill"}
          </Button>
          <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={() => triggerStatus("archived")}>
            {statusMutation.variables === "archived" && statusMutation.isPending ? "Saving…" : "Archive"}
          </Button>
          <DeleteButton
            disabled={busy}
            onConfirm={() => deleteMutation.mutate()}
            isPending={deleteMutation.isPending}
          />
        </>
      ) : (
        <>
          <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={() => triggerStatus("active")}>
            {statusMutation.isPending ? "Saving…" : reopenLabel}
          </Button>
          {wish.status === "archived" && (
            <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={() => triggerStatus("fulfilled")}>
              {statusMutation.variables === "fulfilled" && statusMutation.isPending ? "Saving…" : "Fulfill"}
            </Button>
          )}
          <DeleteButton
            disabled={busy}
            onConfirm={() => deleteMutation.mutate()}
            isPending={deleteMutation.isPending}
          />
        </>
      )}
      {(statusMutation.isError || deleteMutation.isError) && (
        <p role="alert" className="w-full text-sm text-destructive">
          {statusMutation.error?.message ?? deleteMutation.error?.message}
        </p>
      )}
    </div>
  );

  const handleOpen = () => {
    if (!leaving && !busy) setDialogOpen(true);
  };

  return (
    <>
      <li
        className={`relative flex flex-col rounded-[6px] border border-[#D8D4DE] px-4 pb-4 pt-8 transition-[opacity,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_4px_16px_rgba(0,0,0,0.07)] dark:hover:shadow-[0_4px_20px_rgba(0,0,0,0.25)] ${palette.bg}`}
        style={animStyle}
      >
        {/* Ribbon string — extends above the card */}
        <div
          className="absolute left-1/2 top-[-28px] h-10 w-[2px] -translate-x-1/2 bg-amber-400/80 dark:bg-amber-500/60"
          aria-hidden="true"
        />
        {/* Hole */}
        <div
          className="absolute left-1/2 top-[6px] size-3 -translate-x-1/2 rounded-full border border-black/20 bg-background/90 shadow-sm dark:border-white/20"
          aria-hidden="true"
        />

        <div className={`flex flex-1 flex-col items-center gap-3 pb-3 text-center ${palette.text}`}>
          <span className="font-serif text-lg font-medium leading-snug">{wish.title}</span>
          {wish.description && <span className="text-sm leading-relaxed opacity-70">{wish.description}</span>}
          <div className="mt-auto flex flex-col items-center gap-1 pt-2">
            {wish.status === "fulfilled" && (
              <span className="inline-flex items-center rounded-full bg-emerald-200/70 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                Fulfilled ✓
              </span>
            )}
            {wish.status === "archived" && (
              <span className="inline-flex items-center rounded-full bg-black/10 px-2 py-0.5 text-xs font-medium text-muted-foreground dark:bg-white/10">
                Archived
              </span>
            )}
            <span className="text-xs opacity-50">
              <LocalTime iso={wish.createdAt as unknown as string} />
            </span>
          </div>
        </div>

        {/* Count strip */}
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
        {/* Overlay button: covers the whole card for keyboard/pointer access */}
        <button
          type="button"
          className="absolute inset-0 cursor-pointer rounded-[6px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          onClick={handleOpen}
          aria-label={`${wish.title} — open details`}
        />
      </li>

      <WishDetailDialog
        wishId={wish.id}
        title={wish.title}
        description={wish.description}
        status={wish.status}
        palette={palette}
        currentUserId={currentUserId}
        isOwnWish={true}
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setEditing(false);
          statusMutation.reset();
          deleteMutation.reset();
        }}
        manageSlot={manageSlot}
        onMutate={() => queryClient.invalidateQueries({ queryKey: wishesQueryKey() })}
      />
    </>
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
      {saveMutation.isError && (
        <p role="alert" className="text-sm text-destructive">
          {saveMutation.error.message}
        </p>
      )}
    </form>
  );
}

// ─── Tree view ───────────────────────────────────────────────────────────────

function WishTree({
  wishes,
  currentUserId,
  onStatusChange,
  bare,
}: {
  wishes: Wish[];
  currentUserId: string;
  onStatusChange: (id: string) => void;
  bare?: boolean;
}) {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const selectedWish = wishes.find((w) => w.id === selectedId) ?? null;

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "active" | "archived" | "fulfilled" }) => {
      const res = await apiClient.api.wishes[":id"].$patch({ param: { id }, json: { status } });
      if (!res.ok) {
        if (res.status === 422 && status === "active") {
          throw new Error("You've reached the 30-wish limit. Fulfil or archive another wish to reopen this one.");
        }
        throw new Error("Couldn't update wish");
      }
    },
    onSuccess: (_, vars) => {
      onStatusChange(vars.id);
      setSelectedId(null);
      setEditing(false);
      return queryClient.invalidateQueries({ queryKey: wishesQueryKey() });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiClient.api.wishes[":id"].$delete({ param: { id } });
      if (!res.ok) throw new Error("Couldn't delete wish");
    },
    onSuccess: () => {
      setSelectedId(null);
      return queryClient.invalidateQueries({ queryKey: wishesQueryKey() });
    },
  });

  const busy = statusMutation.isPending || deleteMutation.isPending;

  if (wishes.length === 0) {
    return <p className="text-sm text-muted-foreground">No wishes yet. Make one!</p>;
  }

  const manageSlot = selectedWish ? (
    editing ? (
      <EditWishForm wish={selectedWish} onDone={() => setEditing(false)} />
    ) : (
      <div className="flex flex-wrap gap-1.5">
        {selectedWish.status === "active" ? (
          <>
            <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy}
              onClick={() => statusMutation.mutate({ id: selectedWish.id, status: "fulfilled" })}
            >
              {statusMutation.variables?.status === "fulfilled" && statusMutation.isPending ? "Saving…" : "Fulfill"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy}
              onClick={() => statusMutation.mutate({ id: selectedWish.id, status: "archived" })}
            >
              {statusMutation.variables?.status === "archived" && statusMutation.isPending ? "Saving…" : "Archive"}
            </Button>
            <DeleteButton
              disabled={busy}
              onConfirm={() => deleteMutation.mutate(selectedWish.id)}
              isPending={deleteMutation.isPending}
            />
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy}
              onClick={() => statusMutation.mutate({ id: selectedWish.id, status: "active" })}
            >
              {statusMutation.isPending ? "Saving…" : selectedWish.status === "fulfilled" ? "Unfulfill" : "Reopen"}
            </Button>
            {selectedWish.status === "archived" && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={busy}
                onClick={() => statusMutation.mutate({ id: selectedWish.id, status: "fulfilled" })}
              >
                {statusMutation.variables?.status === "fulfilled" && statusMutation.isPending ? "Saving…" : "Fulfill"}
              </Button>
            )}
            <DeleteButton
              disabled={busy}
              onConfirm={() => deleteMutation.mutate(selectedWish.id)}
              isPending={deleteMutation.isPending}
            />
          </>
        )}
        {(statusMutation.isError || deleteMutation.isError) && (
          <p role="alert" className="w-full text-sm text-destructive">
            {statusMutation.error?.message ?? deleteMutation.error?.message}
          </p>
        )}
      </div>
    )
  ) : null;

  // Wishes beyond WISH_POSITIONS capacity shown as a grid below the tree
  const overflow = wishes.slice(WISH_POSITIONS.length);

  return (
    <>
      <WishingTree
        wishes={wishes}
        bare={bare}
        onWishClick={(item) => {
          const w = wishes.find((x) => x.id === item.id);
          if (w) {
            setSelectedId(w.id);
            setEditing(false);
            statusMutation.reset();
            deleteMutation.reset();
          }
        }}
      />

      {overflow.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-x-3 gap-y-10 pt-8 lg:grid-cols-4">
          {overflow.map((wish, i) => (
            <WishItem
              key={wish.id}
              wish={wish}
              currentUserId={currentUserId}
              isRecent={false}
              index={i}
              onStatusChange={onStatusChange}
            />
          ))}
        </ul>
      )}

      {selectedWish && (
        <WishDetailDialog
          wishId={selectedWish.id}
          title={selectedWish.title}
          description={selectedWish.description}
          status={selectedWish.status}
          palette={wishPalette(selectedWish.id)}
          currentUserId={currentUserId}
          isOwnWish={true}
          open={true}
          onClose={() => {
            setSelectedId(null);
            setEditing(false);
            statusMutation.reset();
            deleteMutation.reset();
          }}
          manageSlot={manageSlot}
          onMutate={() => queryClient.invalidateQueries({ queryKey: wishesQueryKey() })}
        />
      )}
    </>
  );
}

// ─── Discover ────────────────────────────────────────────────────────────────

const fetchDiscover = async () => {
  const res = await apiClient.api.wishes.discover.$get();
  if (!res.ok) throw new Error("Couldn't load discover");
  return res.json();
};

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function DiscoverContent({ currentUserId }: { currentUserId: string }) {
  const query = useQuery({
    queryKey: discoverWishesQueryKey(),
    queryFn: fetchDiscover,
    staleTime: HYDRATED_STALE_TIME,
  });

  const [spotlightIds, setSpotlightIds] = useState<string[] | null>(null);
  const [spotlightKey, setSpotlightKey] = useState(0);

  if (query.isPending) return <p className="text-sm text-muted-foreground">Finding wishes…</p>;
  if (query.isError)
    return (
      <p role="alert" className="text-sm text-destructive">
        Couldn&apos;t load wishes.
      </p>
    );

  const all = query.data.wishes;
  const total = query.data.total;

  const handleSpotlight = () => {
    setSpotlightIds(
      shuffle(all)
        .slice(0, 5)
        .map((w) => w.id),
    );
    setSpotlightKey((k) => k + 1);
  };

  return (
    <div className="flex w-full flex-col gap-6">
      {/* Intro -------------------------------------------------------------- */}
      <div className="w-full bg-[#f8f8ef] dark:bg-[#172820] px-4 py-8 text-center [transition:background_500ms,color_500ms]">
        <h1 className="mb-3 mt-2 font-serif text-2xl font-normal text-[#415b49] dark:text-[#dbe8d6]" style={emerge(0)}>
          What are we wishing for?
        </h1>
        <p className="font-serif text-xs leading-relaxed text-[#89958a] dark:text-[#9fb3a0]" style={emerge(1)}>
          Explore what is alive in our community.
          <br />
          Perhaps there is a wish you can help bring to life.
        </p>
        <p className="mt-1 text-xs text-[#89958a] dark:text-[#9fb3a0]" style={emerge(2)}>
          {total === 0
            ? "No active wishes from other members yet."
            : `${total} active wish${total !== 1 ? "es" : ""} from the community`}
        </p>
        {all.length > 5 && (
          <div className="mt-4" style={emerge(3)}>
            <Button type="button" variant="secondary" className="rounded-full px-5 text-xs" onClick={handleSpotlight}>
              <Shuffle className="size-3.5" />
              Surprise me
            </Button>
          </div>
        )}
      </div>

      {/* Spotlight --------------------------------------------------------- */}
      {spotlightIds && spotlightIds.length > 0 && (
        <div
          key={spotlightKey}
          className="rounded-xl border border-primary/25 bg-primary/5 p-4 dark:border-primary/15 dark:bg-primary/8"
        >
          <p className="mb-3 text-xs font-medium uppercase tracking-widest text-primary/70">✨ Just for you</p>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-10 pt-8 lg:grid-cols-4">
            {spotlightIds.flatMap((id, i) => {
              const wish = all.find((w) => w.id === id);
              return wish
                ? [
                    <DiscoverWishCard
                      key={wish.id}
                      wish={wish}
                      currentUserId={currentUserId}
                      style={{
                        animation: "spotlight-pop 0.45s ease-out both",
                        animationDelay: `${i * 90}ms`,
                      }}
                    />,
                  ]
                : [];
            })}
          </ul>
        </div>
      )}

      {/* Full list --------------------------------------------------------- */}
      {all.length > 0 && (
        <>
          {spotlightIds && <p className="text-xs text-muted-foreground">All wishes ↓</p>}
          <ul className="grid grid-cols-2 gap-x-3 gap-y-10 pt-8 lg:grid-cols-4">
            {all.map((wish, i) => (
              <DiscoverWishCard key={wish.id} wish={wish} currentUserId={currentUserId} index={i} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function DiscoverWishCard({
  wish,
  currentUserId,
  style,
  index = 0,
}: {
  wish: DiscoverWish;
  currentUserId: string;
  style?: CSSProperties;
  index?: number;
}) {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);

  const initials = (wish.authorDisplayName ?? "?")
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const palette = wishPalette(wish.id);

  return (
    <>
      <li
        className={`relative flex flex-col rounded-[6px] border border-[#D8D4DE] px-4 pb-4 pt-8 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_4px_16px_rgba(0,0,0,0.07)] dark:hover:shadow-[0_4px_20px_rgba(0,0,0,0.25)] ${palette.bg}`}
        style={style ?? emerge(index)}
      >
        {/* Ribbon string — extends above the card */}
        <div
          className="absolute left-1/2 top-[-28px] h-10 w-[2px] -translate-x-1/2 bg-amber-400/80 dark:bg-amber-500/60"
          aria-hidden="true"
        />
        {/* Hole */}
        <div
          className="absolute left-1/2 top-[6px] size-3 -translate-x-1/2 rounded-full border border-black/20 bg-background/90 shadow-sm dark:border-white/20"
          aria-hidden="true"
        />

        {/* Wish content — centered */}
        <div className={`flex flex-1 flex-col items-center gap-3 pb-3 text-center ${palette.text}`}>
          <span className="font-serif text-lg font-medium leading-snug">{wish.title}</span>
          {wish.description && <span className="text-sm leading-relaxed opacity-70">{wish.description}</span>}
          <div className="mt-auto flex flex-col items-center gap-1 pt-2">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-black/10 text-[10px] font-semibold dark:bg-white/10">
                {initials}
              </span>
              <Link
                href={`/members/${wish.authorSlug ?? wish.authorId}#wishes`}
                className="relative z-10 text-xs font-medium hover:underline"
                onClick={(e) => e.stopPropagation()}
              >
                {wish.authorDisplayName ?? "Member"}
              </Link>
            </div>
            <span className="text-xs opacity-50">
              <LocalTime iso={wish.createdAt as unknown as string} />
            </span>
          </div>
        </div>

        {/* Count strip */}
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
        {/* Overlay button: covers the whole card for keyboard/pointer access */}
        <button
          type="button"
          className="absolute inset-0 cursor-pointer rounded-[6px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => setDialogOpen(true)}
          aria-label={`${wish.title} — open details`}
        />
      </li>

      <WishDetailDialog
        wishId={wish.id}
        title={wish.title}
        description={wish.description}
        palette={palette}
        currentUserId={currentUserId}
        isOwnWish={wish.authorId === currentUserId}
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onMutate={() => queryClient.invalidateQueries({ queryKey: discoverWishesQueryKey() })}
      />
    </>
  );
}
