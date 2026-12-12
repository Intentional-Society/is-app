"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutList, TreePine } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { apiClient } from "@/lib/api";
import type { MemberWish } from "@/lib/api-types";

import { memberWishesQueryKey } from "../../wishes/query-keys";
import { WishCard } from "../../wishes/wish-card";
import { WishDetailDialog } from "../../wishes/wish-detail-dialog";
import { WISH_POSITIONS, WishingTree } from "../../wishes/wishing-tree";

const fetchMemberWishes = async (profileId: string) => {
  const res = await apiClient.api.members[":id"].wishes.$get({ param: { id: profileId } });
  if (!res.ok) throw new Error("Couldn't load wishes");
  return res.json();
};

// The Wishes section of a profile: the member's active wishes, read-only
// apart from reactions and comments. Their own are managed on /wishes.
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

  // The #wishes anchor (Discover links here) exists before the data does.
  if (query.isPending || query.isError) return <div id="wishes" />;

  const { wishes } = query.data;
  const selectedWish = wishes.find((w) => w.id === selectedId);
  // In tree view, the wishes past the tree's spots hang as cards below it.
  const cards = viewMode === "tree" ? wishes.slice(WISH_POSITIONS.length) : wishes;
  const card = (wish: MemberWish) => <WishCard key={wish.id} wish={wish} onOpen={() => setSelectedId(wish.id)} />;

  return (
    <div id="wishes" className="flex w-full max-w-2xl flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 className="text-sm uppercase tracking-wide text-muted-foreground">Wishes</h2>
        <div className="flex items-center gap-2">
          {wishes.length > 0 && (
            <div className="flex overflow-hidden rounded border border-border">
              {(["tree", "list"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewMode(mode)}
                  title={mode === "tree" ? "Tree view" : "List view"}
                  aria-label={mode === "tree" ? "Tree view" : "List view"}
                  aria-pressed={viewMode === mode}
                  className={[
                    "px-2 py-0.5 text-sm transition-colors",
                    mode === "list" ? "border-l border-border" : "",
                    viewMode === mode ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                  ].join(" ")}
                >
                  {mode === "tree" ? <TreePine size={14} /> : <LayoutList size={14} />}
                </button>
              ))}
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
      ) : (
        <>
          {viewMode === "tree" && <WishingTree wishes={wishes} onWishClick={(item) => setSelectedId(item.id)} />}
          {cards.length > 0 && (
            <ul className="grid grid-cols-2 gap-x-3 gap-y-10 pt-8 sm:grid-cols-4">{cards.map(card)}</ul>
          )}
        </>
      )}

      {selectedWish && (
        <WishDetailDialog
          wish={selectedWish}
          currentUserId={currentUserId}
          isOwnWish={isOwnProfile}
          open
          onClose={() => setSelectedId(null)}
          onMutate={() => queryClient.invalidateQueries({ queryKey: memberWishesQueryKey(profileId) })}
        />
      )}
    </div>
  );
}
