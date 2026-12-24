"use client";

import { useQuery } from "@tanstack/react-query";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { SectionHeading } from "@/components/section-heading";
import { apiClient } from "@/lib/api";
import type { RelationCandidate, RelationCandidatesFeed } from "@/lib/api-types";
import { readJson } from "@/lib/read-json";

import { RELATION_CANDIDATES_QUERY_KEY } from "./query-keys";
import type { RelatingTarget } from "./relating-dialog";
import { SuggestionCard } from "./suggestion-card";

const fetchCandidates = async (): Promise<RelationCandidatesFeed> =>
  readJson(await apiClient.api.relations.candidates.$get(), "relations/candidates");

const buildHintAttribution = (candidate: RelationCandidate): string | null => {
  const reason = candidate.reason;
  switch (reason.type) {
    case "hint": {
      const name = reason.hintedBy?.displayName ?? "Someone";
      return `${name} suggested that you know each other.`;
    }
    case "viaInviter": {
      const name = reason.inviter.displayName ?? "Your inviter";
      return `${name} suggested that you know each other.`;
    }
    case "addedYou": {
      return `They have added you to their relational web.`;
    }
    case "recentlyActive":
      return "They've been active here recently.";
    case "member":
      return null;
  }
};

const targetFromCandidate = (candidate: RelationCandidate): RelatingTarget => ({
  id: candidate.id,
  displayName: candidate.displayName,
  avatarUrl: candidate.avatarUrl,
  hintAttribution: buildHintAttribution(candidate),
});

export function WebBuilder({
  onOpenRelating,
  flyingId,
}: {
  onOpenRelating: (target: RelatingTarget) => void;
  // The candidate currently flying into the graph: its slot is held open
  // (visibility:hidden) so the grid doesn't reflow until the fly lands.
  flyingId?: string | null;
}) {
  const { data, isPending, isError } = useQuery({
    queryKey: RELATION_CANDIDATES_QUERY_KEY,
    queryFn: fetchCandidates,
  });

  if (isPending) {
    return <HelperText size="base">Loading suggestions…</HelperText>;
  }
  if (isError && !data) return <ErrorText className="text-base">Couldn't load suggestions.</ErrorText>;

  const { suggestions, otherMembers } = data;
  // Signal-bearing cards (sources 1–4) come first; the pink corner
  // indicator on those cards is enough to differentiate them from the
  // catch-all directory cards (source 5) without a section break.
  const allCandidates = [...suggestions, ...otherMembers];
  const openRelating = (candidate: RelationCandidate) => onOpenRelating(targetFromCandidate(candidate));

  return (
    <section
      aria-labelledby="add-people-heading"
      data-tour="add-people"
      className="flex w-full max-w-3xl flex-col gap-3"
    >
      <SectionHeading id="add-people-heading">Add people to your relational web</SectionHeading>
      {allCandidates.length > 0 ? (
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
          {allCandidates.map((candidate) => (
            <li
              key={candidate.id}
              data-candidate-id={candidate.id}
              className={candidate.id === flyingId ? "invisible" : undefined}
            >
              <SuggestionCard candidate={candidate} onClick={openRelating} />
            </li>
          ))}
        </ul>
      ) : (
        <HelperText size="base">You&apos;ve connected with everyone — no one left to add right now.</HelperText>
      )}
    </section>
  );
}
