"use client";

import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutList, Shuffle, TreePine } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { useState } from "react";

import { initials } from "@/components/avatar";
import { Field } from "@/components/field";
import { HelperText } from "@/components/helper-text";
import { SectionHeading } from "@/components/section-heading";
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
import type { DiscoverWish, Wish } from "@/lib/api-types";
import { memberHref } from "@/lib/member-href";
import { WISH_ACTIVE_LIMIT, type WishStatus } from "@/lib/wishes";

import { discoverWishesQueryKey, HYDRATED_STALE_TIME, wishesQueryKey, wishMutationKey } from "./query-keys";
import { emerge, WishCard, WishStatusBadge } from "./wish-card";
import { WishDetailDialog } from "./wish-detail-dialog";
import { WISH_POSITIONS, WishingTree } from "./wishing-tree";

// The "Room for N more" pill shows from this many active wishes.
const NEAR_LIMIT = WISH_ACTIVE_LIMIT - 5;

const plural = (n: number, word: string, suffix = "s") => `${n} ${word}${n === 1 ? "" : suffix}`;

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
  const atLimit = !query.isPending && activeCount >= WISH_ACTIVE_LIMIT;
  const nearLimit = !query.isPending && activeCount >= NEAR_LIMIT && !atLimit;

  // Plays the arrival animation on a wish that just appeared or moved.
  const markRecent = (id: string) => {
    setRecentWishId(id);
    setTimeout(() => setRecentWishId(null), 900);
  };

  const handleNewWish = (id: string | null) => {
    setShowCreate(false);
    if (id) markRecent(id);
  };

  return (
    <div className="flex w-full flex-col gap-8">
      <section
        className="w-full px-4 pb-6 pt-8 text-center [transition:background_500ms,color_500ms] bg-[#f8f8ef] dark:bg-[#172820]"
        aria-label="The Wishing Tree"
      >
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
                    aria-label="What is a wish?"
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

          {/* Absolute so it doesn't shift the heading. */}
          <div className="absolute right-0 top-1 flex overflow-hidden rounded border border-[#3d4f39]/20 dark:border-[#b8cdb0]/20">
            {(["tree", "list"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                title={mode === "tree" ? "Tree view" : "List view"}
                aria-label={mode === "tree" ? "Tree view" : "List view"}
                aria-pressed={viewMode === mode}
                className={[
                  "px-2 py-1.5 transition-colors",
                  mode === "list" ? "border-l border-[#3d4f39]/20 dark:border-[#b8cdb0]/20" : "",
                  viewMode === mode
                    ? "bg-[#3d4f39]/10 text-[#3d4f39] dark:bg-[#b8cdb0]/10 dark:text-[#b8cdb0]"
                    : "text-[#3d4f39]/45 hover:text-[#3d4f39]/70 dark:text-[#b8cdb0]/45 dark:hover:text-[#b8cdb0]/70",
                ].join(" ")}
              >
                {mode === "tree" ? <TreePine className="size-3.5" /> : <LayoutList className="size-3.5" />}
              </button>
            ))}
          </div>
        </div>

        <p className="mb-1 font-serif text-xs leading-relaxed text-[#89958a] dark:text-[#9fb3a0]" style={emerge(1)}>
          A little space for what could be.
          <br />
          May our wishes grow together.
        </p>

        {query.isPending ? (
          <div className="flex h-[300px] items-center justify-center">
            <p className="text-sm text-[#89958a] dark:text-[#9fb3a0]">Loading…</p>
          </div>
        ) : query.isError ? (
          <p role="alert" className="py-8 text-sm text-destructive">
            Couldn&apos;t load your wishes.
          </p>
        ) : currentWishes.length === 0 ? (
          <p className="py-8 text-sm text-[#89958a] dark:text-[#9fb3a0]">No wishes yet. Make one!</p>
        ) : viewMode === "tree" ? (
          <div style={emerge(3)}>
            <WishTree wishes={currentWishes} currentUserId={currentUserId} onStatusChange={markRecent} />
          </div>
        ) : (
          <ul className="mx-auto mt-4 grid w-full max-w-2xl grid-cols-2 gap-x-3 gap-y-10 pt-4 text-left lg:grid-cols-4">
            {currentWishes.map((wish, i) => (
              <WishItem
                key={wish.id}
                wish={wish}
                currentUserId={currentUserId}
                isRecent={wish.id === recentWishId}
                index={i}
                onStatusChange={markRecent}
              />
            ))}
          </ul>
        )}

        {showCreate && (
          <div className="mx-auto mt-4 w-full max-w-lg text-left">
            <CreateWishForm onDone={handleNewWish} />
          </div>
        )}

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
            ✦ Room for {plural(WISH_ACTIVE_LIMIT - activeCount, "more wish", "es")}
          </p>
        )}

        {!query.isPending && !query.isError && (
          <p className="text-xs text-[#89958a] dark:text-[#9fb3a0]">
            {plural(activeCount, "wish", "es")} · growing together
          </p>
        )}
      </section>

      {!query.isPending && !query.isError && pastWishes.length > 0 && (
        <section className="flex flex-col gap-4" aria-labelledby="past-wishes-heading">
          <SectionHeading variant="label" id="past-wishes-heading" className="text-sm">
            Past / Fulfilled Wishes
          </SectionHeading>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-10 pt-8 lg:grid-cols-4">
            {pastWishes.map((wish, i) => (
              <WishItem
                key={wish.id}
                wish={wish}
                currentUserId={currentUserId}
                isRecent={wish.id === recentWishId}
                index={i}
                onStatusChange={markRecent}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// onDone gets the new wish's id, or null on cancel.
function CreateWishForm({ onDone }: { onDone: (newWishId: string | null) => void }) {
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
          throw new Error(`You've reached the ${WISH_ACTIVE_LIMIT}-wish limit. Fulfil or archive a wish to make room.`);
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
      <Field label="Title" htmlFor="wish-title" className="gap-1">
        <Input
          id="wish-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What do you wish for?"
          disabled={createMutation.isPending}
          autoFocus
        />
      </Field>
      <Field
        label={
          <>
            Description <span className="text-muted-foreground">(optional)</span>
          </>
        }
        htmlFor="wish-description"
        className="gap-1"
      >
        <Textarea
          id="wish-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="What is this wish about? How could others help?"
          rows={3}
          disabled={createMutation.isPending}
        />
      </Field>
      <div className="flex items-center gap-2">
        <Button type="submit" variant="secondary" disabled={!title.trim() || createMutation.isPending}>
          {createMutation.isPending ? "Saving…" : "Save wish"}
        </Button>
        <Button type="button" variant="ghost" disabled={createMutation.isPending} onClick={() => onDone(null)}>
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

// A wish with a status change or delete still running; its dialog stays shut,
// so the request can't be sent twice. The dialog's own controls can't see it
// once a close has unmounted them.
const isWishBusy = (queryClient: QueryClient, wishId: string) =>
  queryClient.isMutating({ mutationKey: wishMutationKey(wishId) }) > 0;

// The author's controls in a wish's dialog: edit, the status changes the
// wish's status allows, and delete. It lives inside the dialog, so closing
// the dialog resets it. onStatusStart and onStatusError bracket an archive
// or fulfil of an active wish, for a card that animates out of the active
// list while the request runs. A past wish stays in its list, so it doesn't
// animate.
function WishManagePanel({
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
      {(statusMutation.isError || deleteMutation.isError) && (
        <p role="alert" className="w-full text-sm text-destructive">
          {statusMutation.error?.message ?? deleteMutation.error?.message}
        </p>
      )}
    </div>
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
  // Set when an active wish's archive or fulfil starts. Left set on success:
  // the card unmounts when the list refetches, and clearing it first pops it back.
  const [leaving, setLeaving] = useState<"fulfilled" | "default" | null>(null);

  const animStyle: CSSProperties = leaving
    ? { animation: leaving === "fulfilled" ? "wish-fulfill 0.5s ease-out both" : "wish-out 0.28s ease-out both" }
    : isRecent
      ? { animation: "wish-in 0.5s ease-out both" }
      : emerge(index);

  return (
    <>
      <WishCard
        wish={wish}
        style={animStyle}
        meta={<WishStatusBadge status={wish.status} />}
        onOpen={() => {
          if (!leaving && !isWishBusy(queryClient, wish.id)) setDialogOpen(true);
        }}
      />
      <WishDetailDialog
        wish={wish}
        currentUserId={currentUserId}
        isOwnWish
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onMutate={() => queryClient.invalidateQueries({ queryKey: wishesQueryKey() })}
        manageSlot={
          <WishManagePanel
            wish={wish}
            onStatusStart={(status) => setLeaving(status === "fulfilled" ? "fulfilled" : "default")}
            onStatusError={() => setLeaving(null)}
            onStatusChanged={() => {
              setDialogOpen(false);
              onStatusChange(wish.id);
            }}
            onDeleted={() => setDialogOpen(false)}
          />
        }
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

// The tree has WISH_POSITIONS.length spots; the rest of the wishes hang as
// cards below it.
function WishTree({
  wishes,
  currentUserId,
  onStatusChange,
}: {
  wishes: Wish[];
  currentUserId: string;
  onStatusChange: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedWish = wishes.find((w) => w.id === selectedId);
  const overflow = wishes.slice(WISH_POSITIONS.length);

  return (
    <>
      <WishingTree
        wishes={wishes}
        bare
        onWishClick={(item) => {
          if (!isWishBusy(queryClient, item.id)) setSelectedId(item.id);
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
          wish={selectedWish}
          currentUserId={currentUserId}
          isOwnWish
          open
          onClose={() => setSelectedId(null)}
          onMutate={() => queryClient.invalidateQueries({ queryKey: wishesQueryKey() })}
          manageSlot={
            <WishManagePanel
              wish={selectedWish}
              onStatusChanged={() => {
                onStatusChange(selectedWish.id);
                setSelectedId(null);
              }}
              onDeleted={() => setSelectedId(null)}
            />
          }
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

const SPOTLIGHT_SIZE = 5;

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

  if (query.isPending) return <HelperText>Finding wishes…</HelperText>;
  if (query.isError)
    return (
      <p role="alert" className="text-sm text-destructive">
        Couldn&apos;t load wishes.
      </p>
    );

  const all = query.data.wishes;
  const total = query.data.total;
  const spotlight = (spotlightIds ?? []).flatMap((id) => all.filter((w) => w.id === id));

  const handleSpotlight = () => {
    setSpotlightIds(
      shuffle(all)
        .slice(0, SPOTLIGHT_SIZE)
        .map((w) => w.id),
    );
    setSpotlightKey((k) => k + 1);
  };

  return (
    <div className="flex w-full flex-col gap-6">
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
            : `${plural(total, "active wish", "es")} from the community`}
        </p>
        {all.length > SPOTLIGHT_SIZE && (
          <div className="mt-4" style={emerge(3)}>
            <Button type="button" variant="secondary" className="rounded-full px-5 text-xs" onClick={handleSpotlight}>
              <Shuffle className="size-3.5" />
              Surprise me
            </Button>
          </div>
        )}
      </div>

      {spotlight.length > 0 && (
        <div
          key={spotlightKey}
          className="rounded-xl border border-primary/25 bg-primary/5 p-4 dark:border-primary/15 dark:bg-primary/8"
        >
          <p className="mb-3 text-xs font-medium uppercase tracking-widest text-primary/70">✨ Just for you</p>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-10 pt-8 lg:grid-cols-4">
            {spotlight.map((wish, i) => (
              <DiscoverWishCard
                key={wish.id}
                wish={wish}
                currentUserId={currentUserId}
                style={{ animation: "spotlight-pop 0.45s ease-out both", animationDelay: `${i * 90}ms` }}
              />
            ))}
          </ul>
        </div>
      )}

      {all.length > 0 && (
        <>
          {spotlightIds && <HelperText size="xs">All wishes ↓</HelperText>}
          <ul className="grid grid-cols-2 gap-x-3 gap-y-10 pt-8 lg:grid-cols-4">
            {all.map((wish, i) => (
              <DiscoverWishCard key={wish.id} wish={wish} currentUserId={currentUserId} style={emerge(i)} />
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
}: {
  wish: DiscoverWish;
  currentUserId: string;
  style: CSSProperties;
}) {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <>
      <WishCard
        wish={wish}
        style={style}
        onOpen={() => setDialogOpen(true)}
        meta={
          <div className="flex items-center gap-1.5">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-black/10 text-[10px] font-semibold dark:bg-white/10">
              {initials(wish.authorDisplayName)}
            </span>
            <Link
              href={`${memberHref({ id: wish.authorId, slug: wish.authorSlug })}#wishes`}
              className="relative z-10 text-xs font-medium hover:underline"
            >
              {wish.authorDisplayName ?? "Member"}
            </Link>
          </div>
        }
      />
      <WishDetailDialog
        wish={wish}
        currentUserId={currentUserId}
        isOwnWish={wish.authorId === currentUserId}
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onMutate={() => queryClient.invalidateQueries({ queryKey: discoverWishesQueryKey() })}
      />
    </>
  );
}
