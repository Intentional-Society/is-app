"use client";

import { useEffect, useRef } from "react";
import type { Controls } from "react-joyride";

import { Tour, type TourStep } from "@/components/tour";

const STEPS: TourStep[] = [
  {
    target: "body",
    placement: "center",
    title: "Mapping your relational web",
    content: "A network is made of connections — mapping them is hopefully fun and useful! We'll show you how...",
  },
  {
    target: "[data-tour='add-people']",
    title: "Adding people you know",
    content: "Click anyone here, and say how well you know them. Go ahead and try one now!",
    placement: "top",
  },
  {
    target: "[data-tour='graph']",
    title: "Seeing your web",
    content: "Your connections show up here. The ? in the corner has more navigation tips.",
    placement: "bottom",
  },
  {
    target: "[data-tour='done-button']",
    title: "Finish by clicking Done",
    content:
      "No notifications are sent, but your relations become hints for others. Click Done now! (You can add more anytime.)",
    // Done now sits in the canvas's lower-left corner, so the tooltip floats
    // above it (left would push it off the canvas edge).
    placement: "top",
    // No primary button on the final step — the spotlighted Done
    // button on the page is the only finisher.
    buttons: ["back", "skip"],
  },
];

export function WelcomeTour({
  run,
  advanceToken,
  onClose,
}: {
  run: boolean;
  // Each increment advances one step. The initial value is ignored, so a
  // replay's fresh mount doesn't advance.
  advanceToken: number;
  onClose: () => void;
}) {
  const controlsRef = useRef<Controls | null>(null);
  const lastAdvanceTokenRef = useRef(advanceToken);

  useEffect(() => {
    if (advanceToken === lastAdvanceTokenRef.current) return;
    lastAdvanceTokenRef.current = advanceToken;
    controlsRef.current?.next();
  }, [advanceToken]);

  return (
    <Tour
      steps={STEPS}
      run={run}
      onEvent={(_data, controls) => {
        controlsRef.current = controls;
      }}
      onEnd={onClose}
      locale={{ skip: "Dismiss tour" }}
      // "skip" is a one-click way out for members who'd rather poke around.
      buttons={["back", "skip", "primary"]}
      showProgress
    />
  );
}
