"use client";

import type { CSSProperties, ReactNode } from "react";

import { LocalTime } from "@/components/local-time";

// The tanzaku (paper wish strip) look shared by the /wishes page and the
// profile Wishes section.

export type WishPalette = { bg: string; text: string };

const TANZAKU_PALETTES: readonly WishPalette[] = [
  { bg: "bg-[#E2D9F5] dark:bg-[#403453]", text: "text-[#34333D] dark:text-[#E5D8FA]" }, // Lilac
  { bg: "bg-[#F9DFE6] dark:bg-[#50343F]", text: "text-[#34333D] dark:text-[#F5D6E2]" }, // Blush
  { bg: "bg-[#D8E4FA] dark:bg-[#303F5C]", text: "text-[#34333D] dark:text-[#D7E3FF]" }, // Periwinkle
  { bg: "bg-[#FBEDBE] dark:bg-[#50462D]", text: "text-[#34333D] dark:text-[#F7E6B3]" }, // Sunlight
  { bg: "bg-[#D7EDDF] dark:bg-[#2D473E]", text: "text-[#34333D] dark:text-[#D0EFDF]" }, // Mint
];

const ARCHIVED_PALETTE: WishPalette = {
  bg: "bg-[oklch(0.93_0.004_250)] dark:bg-[oklch(0.32_0.012_80)]",
  text: "text-foreground",
};

// Stable per wish: a hash of the id picks the color. Archived wishes are grey.
export function wishPalette(wish: { id: string; status?: string }): WishPalette {
  if (wish.status === "archived") return ARCHIVED_PALETTE;
  let h = 0;
  for (const c of wish.id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return TANZAKU_PALETTES[Math.abs(h) % TANZAKU_PALETTES.length];
}

// Staggered fade-in for the nth element of a page.
export const emerge = (i: number): CSSProperties => ({
  animation: "wish-emerge 0.9s ease-out both",
  animationDelay: `${150 + i * 120}ms`,
});

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function WishStatusBadge({ status, className = "" }: { status?: string; className?: string }) {
  if (status === "fulfilled") {
    return (
      <span
        className={`inline-flex items-center rounded-full bg-emerald-200/70 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300 ${className}`}
      >
        Fulfilled ✓
      </span>
    );
  }
  if (status === "archived") {
    return (
      <span
        className={`inline-flex items-center rounded-full bg-black/10 px-2 py-0.5 text-xs font-medium text-muted-foreground dark:bg-white/10 ${className}`}
      >
        Archived
      </span>
    );
  }
  return null;
}

// The ribbon and hole a tanzaku hangs by; the class names place and size them.
export function WishHanger({ ribbonClassName, holeClassName }: { ribbonClassName: string; holeClassName: string }) {
  return (
    <>
      <div
        className={`absolute left-1/2 w-[2px] -translate-x-1/2 bg-amber-400/80 dark:bg-amber-500/60 ${ribbonClassName}`}
        aria-hidden="true"
      />
      <div
        className={`absolute left-1/2 -translate-x-1/2 rounded-full border border-black/20 bg-background/90 shadow-sm dark:border-white/20 ${holeClassName}`}
        aria-hidden="true"
      />
    </>
  );
}

export type WishCardWish = {
  id: string;
  title: string;
  description?: string | null;
  status?: string;
  createdAt: string;
  reactionCount: number;
  commentCount: number;
};

// One wish as a hanging card, in a <ul>. The whole card is a button that
// calls onOpen; `meta` (a status badge, an author link) sits above the date
// and needs `relative z-10` to stay clickable over it.
export function WishCard({
  wish,
  onOpen,
  meta,
  style,
}: {
  wish: WishCardWish;
  onOpen: () => void;
  meta?: ReactNode;
  style?: CSSProperties;
}) {
  const palette = wishPalette(wish);
  return (
    <li
      className={`relative flex flex-col rounded-[6px] border border-[#D8D4DE] px-4 pb-4 pt-8 transition-[opacity,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_4px_16px_rgba(0,0,0,0.07)] dark:hover:shadow-[0_4px_20px_rgba(0,0,0,0.25)] ${palette.bg}`}
      style={style}
    >
      <WishHanger ribbonClassName="top-[-28px] h-10" holeClassName="top-[6px] size-3" />

      <div className={`flex flex-1 flex-col items-center gap-3 pb-3 text-center ${palette.text}`}>
        <span className="font-serif text-lg font-medium leading-snug">{wish.title}</span>
        {wish.description && <span className="text-sm leading-relaxed opacity-70">{wish.description}</span>}
        <div className="mt-auto flex flex-col items-center gap-1 pt-2">
          {meta}
          <span className="text-xs opacity-50">
            <LocalTime iso={wish.createdAt} />
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 border-t border-black/10 pt-2 text-xs text-foreground/50 dark:border-white/10">
        {wish.reactionCount > 0 || wish.commentCount > 0 ? (
          <>
            {wish.reactionCount > 0 && <span>{plural(wish.reactionCount, "reaction")}</span>}
            {wish.reactionCount > 0 && wish.commentCount > 0 && <span aria-hidden>·</span>}
            {wish.commentCount > 0 && <span>{plural(wish.commentCount, "comment")}</span>}
          </>
        ) : (
          <span className="opacity-60">React or comment</span>
        )}
      </div>

      <button
        type="button"
        className="absolute inset-0 cursor-pointer rounded-[6px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        onClick={onOpen}
        aria-label={`${wish.title} — open details`}
      />
    </li>
  );
}
