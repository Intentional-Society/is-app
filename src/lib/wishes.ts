// Wish rules shared by the API (src/server/wishes.ts) and the /wishes and
// profile UIs. The reactions table's CHECK constraint lists the same reaction
// keys; a new key needs a migration as well as an entry here.

import { isOneOf } from "@/lib/guards";

export const WISH_ACTIVE_LIMIT = 30;
export const WISH_TITLE_MAX = 200;
export const WISH_DESCRIPTION_MAX = 5000;
export const WISH_COMMENT_MAX = 5000;

export const WISH_STATUSES = ["active", "archived", "fulfilled"] as const;
export type WishStatus = (typeof WISH_STATUSES)[number];

export const WISH_REACTIONS = [
  { key: "love", emoji: "❤️", label: "Love it!" },
  { key: "me_too", emoji: "🙌", label: "Me too!" },
  { key: "supportive", emoji: "🌟", label: "Supportive" },
  { key: "help", emoji: "🤝", label: "Let me help!" },
] as const;
export type WishReactionKey = (typeof WISH_REACTIONS)[number]["key"];

export const isWishStatus = (value: unknown): value is WishStatus => isOneOf(WISH_STATUSES, value);

export const isWishReactionKey = (value: unknown): value is WishReactionKey =>
  WISH_REACTIONS.some((reaction) => reaction.key === value);
