"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type { EventData, Joyride as JoyrideType, Step } from "react-joyride";

// react-joyride reads `window` at module load, which would crash SSR. Joyride is
// a named export, so it's wrapped into the default that dynamic() expects.
const Joyride = dynamic(() => import("react-joyride").then((m) => ({ default: m.Joyride })), { ssr: false });

type JoyrideProps = ComponentProps<typeof JoyrideType>;

export type TourStep = Step;

// A guided tour in the app's style. The tooltip opens at once instead of behind
// a pulsing beacon, and a click on the backdrop doesn't end the tour.
//
// `onEnd` fires only when the member ends it: joyride also reports "skipped" when
// it is torn down (hot reload, a re-render, navigating away), and treating that as
// a dismissal would hide the tour from that tab for good.
export function Tour({
  steps,
  run,
  buttons = ["primary"],
  showProgress = false,
  locale,
  onEvent,
  onEnd,
}: Pick<JoyrideProps, "steps" | "run" | "locale" | "onEvent"> & {
  buttons?: NonNullable<Step["buttons"]>;
  showProgress?: boolean;
  onEnd: () => void;
}) {
  return (
    <Joyride
      steps={steps}
      run={run}
      locale={locale}
      // The primary button advances through the steps.
      continuous
      onEvent={(data, controls) => {
        onEvent?.(data, controls);
        if (isEndedByMember(data)) onEnd();
      }}
      options={{
        skipBeacon: true,
        showProgress,
        buttons,
        overlayClickAction: false,
        // The brand teal, close to --primary; joyride needs a literal colour.
        primaryColor: "#4a7c7a",
        zIndex: 10000,
      }}
    />
  );
}

// The last button's completion arrives as action "next" or "update", but only
// completion has the status "finished".
const isEndedByMember = ({ type, status, action }: EventData) =>
  type === "tour:end" && (status === "finished" || action === "skip" || action === "close");
