import { defaultFilter } from "cmdk";

import type { MemberSummary } from "@/lib/api-types";

// Member search scoring, shared by MemberTypeahead and the directory filter.

// Floor applied to cmdk's fuzzy score. Below it, an item is treated as no
// match. Tune here and both surfaces move together.
export const MEMBER_SEARCH_THRESHOLD = 0.8;

// "Bob (Benya) Smith" → ["Bob", "Benya", "Smith"], so a nickname matches as a
// whole word; behind "(" it would miss the word-start bonus (#409).
const nameTokens = (name: string | null): string[] => (name ?? "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Name words, location and interests: matchable, but ranked below the display
// name.
export const memberKeywords = (m: MemberSummary): string[] =>
  [...nameTokens(m.displayName), m.location ?? "", ...(m.keywords ?? [])].filter(Boolean);

// A cmdk CommandFilter, for <Command filter={...}>.
export const memberSearchFilter = (value: string, search: string, keywords?: string[]): number => {
  const score = defaultFilter(value, search, keywords);
  return score >= MEMBER_SEARCH_THRESHOLD ? score : 0;
};

// Score a whole member against a query, for non-cmdk callers like the
// directory list. Returns 0 when the match doesn't clear the threshold.
export const scoreMember = (m: MemberSummary, query: string): number =>
  memberSearchFilter(m.displayName ?? "", query, memberKeywords(m));
