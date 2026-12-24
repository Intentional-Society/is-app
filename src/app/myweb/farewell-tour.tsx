"use client";

import { Tour, type TourStep } from "@/components/tour";

// After a first-time member's Done, the end of onboarding (#399). It
// spotlights the top bar, so the way onward is the lesson.
const STEPS: TourStep[] = [
  {
    target: "[data-tour='top-bar']",
    title: "You're all set!",
    placement: "bottom",
    content: (
      <>
        That&apos;s the whole tour — your web is saved, and you can hit &quot;Edit&quot; to add more relationships.
        <br />
        <br />
        Up top: the house (left) takes you home, and the menu (right) opens everything else. Welcome to the IS Web App!
      </>
    ),
  },
];

export function FarewellTour({ run, onClose }: { run: boolean; onClose: () => void }) {
  return <Tour steps={STEPS} run={run} onEnd={onClose} locale={{ last: "Thanks!" }} />;
}
