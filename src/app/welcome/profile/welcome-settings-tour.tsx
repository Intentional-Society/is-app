"use client";

import { Tour, type TourStep } from "@/components/tour";

// The title is the save confirmation, since the overlay hides the form's own
// status line. The step spotlights the Settings panel the save opened (#399).
const STEPS: TourStep[] = [
  {
    target: "[data-tour='settings-panel']",
    title: "Profile saved!",
    placement: "top",
    content:
      "One more thing — we've opened the Settings tab for you. Your (optional) password, emergency contact info, and other settings live here. Take a look before you continue.",
  },
];

export function WelcomeSettingsTour({ run, onClose }: { run: boolean; onClose: () => void }) {
  return <Tour steps={STEPS} run={run} onEnd={onClose} locale={{ last: "Got it" }} />;
}
