"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutList, TreePine } from "lucide-react";
import type { CSSProperties } from "react";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { Field } from "@/components/field";
import { SectionHeading } from "@/components/section-heading";
import { Button } from "@/components/ui/button";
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
import type { Wish } from "@/lib/api-types";
import { HYDRATED_STALE_TIME } from "@/lib/hydrated-stale-time";
import { plural } from "@/lib/plural";
import { WISH_ACTIVE_LIMIT } from "@/lib/wishes";

import { wishesQueryKey } from "./query-keys";
import { emerge, WishCard, WishStatusBadge } from "./wish-card";
import { WishDetailDialog } from "./wish-detail-dialog";
import { isWishBusy, WishManagePanel } from "./wish-manage-panel";
import { WISH_POSITIONS, WishingTree } from "./wishing-tree";

// The "Room for N more" pill shows from this many active wishes.
const NEAR_LIMIT = WISH_ACTIVE_LIMIT - 5;

const fetchWishes = async () => {
  const res = await apiClient.api.wishes.$get();
  if (!res.ok) throw new Error("Couldn't load wishes");
  return res.json();
};

export function MyWishes({ currentUserId }: { currentUserId: string }) {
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
        className="w-full px-4 pb-6 pt-8 text-center [transition:background_500ms,color_500ms] bg-wt-surface"
        aria-label="The Wishing Tree"
      >
        <div className="relative mb-3 mt-2 flex items-start justify-center">
          <div className="flex items-center gap-2">
            <h1 className="font-serif text-2xl font-normal text-wt-heading" style={emerge(0)}>
              The Wishing Tree
            </h1>
            <Popover>
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    aria-label="What is a wish?"
                    className="mt-2.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-wt-text/35 text-[8px] font-medium text-wt-text/65 transition-colors hover:border-wt-text/65 hover:text-wt-text dark:text-wt-text/55 dark:hover:text-wt-text"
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
          <div className="absolute right-0 top-1 flex overflow-hidden rounded border border-wt-control/20">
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
                  mode === "list" ? "border-l border-wt-control/20" : "",
                  viewMode === mode
                    ? "bg-wt-control/10 text-wt-control"
                    : "text-wt-control/45 hover:text-wt-control/70",
                ].join(" ")}
              >
                {mode === "tree" ? <TreePine className="size-3.5" /> : <LayoutList className="size-3.5" />}
              </button>
            ))}
          </div>
        </div>

        <p className="mb-1 font-serif text-xs leading-relaxed text-wt-text" style={emerge(1)}>
          A little space for what could be.
          <br />
          May our wishes grow together.
        </p>

        {query.isPending ? (
          <div className="flex h-[300px] items-center justify-center">
            <p className="text-sm text-wt-text">Loading…</p>
          </div>
        ) : query.isError ? (
          <ErrorText className="py-8">Couldn't load your wishes.</ErrorText>
        ) : currentWishes.length === 0 ? (
          <p className="py-8 text-sm text-wt-text">No wishes yet. Make one!</p>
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
            ✦ Room for {plural(WISH_ACTIVE_LIMIT - activeCount, "more wish", "more wishes")}
          </p>
        )}

        {!query.isPending && !query.isError && (
          <p className="text-xs text-wt-text">{plural(activeCount, "wish", "wishes")} · growing together</p>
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
      <ErrorText>{createMutation.error?.message}</ErrorText>
    </form>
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
