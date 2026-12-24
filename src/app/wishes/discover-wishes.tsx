"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Shuffle } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { useState } from "react";

import { initials } from "@/components/avatar";
import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";
import type { DiscoverWish } from "@/lib/api-types";
import { HYDRATED_STALE_TIME } from "@/lib/hydrated-stale-time";
import { memberHref } from "@/lib/member-href";
import { plural } from "@/lib/plural";

import { discoverWishesQueryKey } from "./query-keys";
import { emerge, WishCard } from "./wish-card";
import { WishDetailDialog } from "./wish-detail-dialog";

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

export function DiscoverWishes({ currentUserId }: { currentUserId: string }) {
  const query = useQuery({
    queryKey: discoverWishesQueryKey(),
    queryFn: fetchDiscover,
    staleTime: HYDRATED_STALE_TIME,
  });

  const [spotlightIds, setSpotlightIds] = useState<string[] | null>(null);
  const [spotlightKey, setSpotlightKey] = useState(0);

  if (query.isPending) return <HelperText>Finding wishes…</HelperText>;
  if (query.isError) return <ErrorText>Couldn't load wishes.</ErrorText>;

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
      <div className="w-full bg-wt-surface px-4 py-8 text-center [transition:background_500ms,color_500ms]">
        <h2 className="mb-3 mt-2 font-serif text-2xl font-normal text-wt-heading" style={emerge(0)}>
          What are we wishing for?
        </h2>
        <p className="font-serif text-xs leading-relaxed text-wt-text" style={emerge(1)}>
          Explore what is alive in our community.
          <br />
          Perhaps there is a wish you can help bring to life.
        </p>
        <p className="mt-1 text-xs text-wt-text" style={emerge(2)}>
          {total === 0
            ? "No active wishes from other members yet."
            : `${plural(total, "active wish", "active wishes")} from the community`}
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
