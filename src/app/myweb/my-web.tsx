"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { PageHeader } from "@/components/page-header";
import { apiClient } from "@/lib/api";
import type { RelationCandidatesFeed } from "@/lib/api-types";
import { readJson } from "@/lib/read-json";

import { FarewellTour } from "./farewell-tour";
import { FlyCard } from "./fly-card";
import { RELATION_CANDIDATES_QUERY_KEY, refreshRelations, showNewRelation } from "./query-keys";
import { RelatingDialog, type RelatingTarget } from "./relating-dialog";
import { WebBuilder } from "./web-builder";
import { WebGraph } from "./web-graph";
import { WelcomeTour } from "./welcome-tour";

type Mode = "edit" | "view";

const TOUR_DISMISSED_KEY = "isweb-welcome-tour-dismissed";

// How long a just-related card takes to fly from the list into the graph.
const FLY_DURATION_MS = 550;

type Flying = {
  candidateId: string;
  card: { displayName: string | null; avatarUrl: string | null; location: string | null };
  sourceRect: { left: number; top: number; width: number; height: number };
  target: { x: number; y: number };
};

// Done is the only writer of last-updated-web, which feeds others' "recently
// active" suggestions; individual edits don't bump it.
const useMarkDone = (onDone: () => void) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => readJson(await apiClient.api.me["last-updated-web"].$put(), "me/last-updated-web"),
    onSuccess: () => {
      refreshRelations(queryClient);
      onDone();
    },
  });
};

export function MyWeb({ initialLastUpdatedWeb }: { initialLastUpdatedWeb: Date | null }) {
  // A first visit opens in Edit, so a new member doesn't face a blank graph.
  const [mode, setMode] = useState<Mode>(initialLastUpdatedWeb ? "view" : "edit");
  // Both the suggestion feed and the graph open the relating dialog.
  const [relatingTarget, setRelatingTarget] = useState<RelatingTarget | null>(null);
  // Controlled so the tour can be replayed. The first-run decision runs in an
  // effect so SSR markup matches the hydrated tree; e2e tests turn the tour off
  // by presetting the sessionStorage flag.
  const [tourRun, setTourRun] = useState(false);
  // Bumped on replay to remount Joyride; toggling `run` alone doesn't reliably
  // reset stepIndex.
  const [tourKey, setTourKey] = useState(0);
  // Bumped after a relation, advancing the tour past its "click anyone" step.
  const [tourAdvanceToken, setTourAdvanceToken] = useState(0);
  // A first visit's first Done click plays the farewell (#399). Eligibility is
  // set at mount, so dismissing the tour midway doesn't cancel it.
  const [farewellEligible, setFarewellEligible] = useState(false);
  const [farewellRun, setFarewellRun] = useState(false);
  useEffect(() => {
    if (initialLastUpdatedWeb !== null) return;
    if (window.sessionStorage.getItem(TOUR_DISMISSED_KEY) === "1") return;
    setTourRun(true);
    setFarewellEligible(true);
  }, [initialLastUpdatedWeb]);
  const markDone = useMarkDone(() => {
    setMode("view");
    if (farewellEligible) {
      setFarewellEligible(false);
      setFarewellRun(true);
    }
  });

  const queryClient = useQueryClient();
  const [flying, setFlying] = useState<Flying | null>(null);

  // A relation made from a feed card flies the card into the graph; one made
  // from an edge shows at once.
  const handleRelated = useCallback(
    (relateeId: string) => {
      if (tourRun) setTourAdvanceToken((t) => t + 1);
      const feed = queryClient.getQueryData<RelationCandidatesFeed>(RELATION_CANDIDATES_QUERY_KEY);
      const candidate = feed && [...feed.suggestions, ...feed.otherMembers].find((c) => c.id === relateeId);
      const cardEl = document.querySelector(`[data-candidate-id="${relateeId}"]`);
      const graphEl = document.querySelector('[data-tour="graph"]');
      if (!candidate || !cardEl || !graphEl) {
        showNewRelation(queryClient, relateeId);
        return;
      }
      const r = cardEl.getBoundingClientRect();
      const g = graphEl.getBoundingClientRect();
      setFlying({
        candidateId: relateeId,
        card: { displayName: candidate.displayName, avatarUrl: candidate.avatarUrl, location: candidate.location },
        sourceRect: { left: r.left, top: r.top, width: r.width, height: r.height },
        target: { x: g.left + g.width / 2, y: g.top + g.height / 2 },
      });
    },
    [queryClient, tourRun],
  );

  const handleFlyDone = useCallback(() => {
    if (flying) showNewRelation(queryClient, flying.candidateId);
    setFlying(null);
  }, [flying, queryClient]);

  const dismissTour = () => {
    setTourRun(false);
    window.sessionStorage.setItem(TOUR_DISMISSED_KEY, "1");
  };

  // Done finishes the tour; close it now rather than after the mutation.
  const handleDoneClick = () => {
    dismissTour();
    markDone.mutate();
  };

  const replayTour = () => {
    // The tour's targets exist only in edit mode.
    setMode("edit");
    window.sessionStorage.removeItem(TOUR_DISMISSED_KEY);
    setTourKey((k) => k + 1);
    setTourRun(true);
  };

  return (
    <div className="flex w-full flex-col items-center gap-6">
      {/* Here rather than in page.tsx so the farewell can hide it: the header
       * sits in the spotlit strip and would compete with the icons it
       * introduces. Visibility, not display, keeps the layout stable. */}
      <PageHeader title="My web" className={farewellRun ? "invisible" : undefined} />
      {/* Below 900px the graph bleeds edge to edge out of the page padding. */}
      <div className="w-full max-[900px]:mx-[calc(50%_-_50vw)] max-[900px]:w-screen">
        <WebGraph
          expanded={mode === "view"}
          onOpenRelating={setRelatingTarget}
          onReplayTour={replayTour}
          mode={mode}
          onEdit={() => setMode("edit")}
          onDone={handleDoneClick}
          donePending={markDone.isPending}
          doneError={markDone.isError}
        />
      </div>

      {mode === "edit" && (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
          <WebBuilder onOpenRelating={setRelatingTarget} flyingId={flying?.candidateId ?? null} />
        </div>
      )}

      <RelatingDialog target={relatingTarget} onClose={() => setRelatingTarget(null)} onRelated={handleRelated} />
      {flying && (
        <FlyCard
          card={flying.card}
          sourceRect={flying.sourceRect}
          target={flying.target}
          durationMs={FLY_DURATION_MS}
          onDone={handleFlyDone}
        />
      )}
      <WelcomeTour key={tourKey} run={tourRun} advanceToken={tourAdvanceToken} onClose={dismissTour} />
      <FarewellTour run={farewellRun} onClose={() => setFarewellRun(false)} />
    </div>
  );
}
