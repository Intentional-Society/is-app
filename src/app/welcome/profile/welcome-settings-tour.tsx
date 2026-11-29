"use client";

import dynamic from "next/dynamic";
import type { Controls, EventData, Step } from "react-joyride";

// react-joyride v3 reads `window` at module load, which would crash the
// SSR of any client component that imports it. dynamic + ssr:false keeps
// it client-only. Joyride is a named export, so wrap it into a default.
const Joyride = dynamic(() => import("react-joyride").then((m) => ({ default: m.Joyride })), { ssr: false });

// The title is the save confirmation, since the overlay hides the form's own
// status line. The step spotlights the Settings panel the save opened (#399).
const STEPS: Step[] = [
  {
    target: "[data-tour='settings-panel']",
    title: "Profile saved!",
    placement: "top",
    content:
      "One more thing — we've opened the Settings tab for you. Your (optional) password, emergency contact info, and other settings live here. Take a look before you continue.",
  },
];

// Endings are detected as in FarewellTour.
export function WelcomeSettingsTour({ run, onClose }: { run: boolean; onClose: () => void }) {
  const handleEvent = (data: EventData, _controls: Controls) => {
    if (data.type === "tour:end" && (data.status === "finished" || data.action === "skip" || data.action === "close")) {
      onClose();
    }
  };

  return (
    <Joyride
      steps={STEPS}
      run={run}
      onEvent={handleEvent}
      continuous
      locale={{ last: "Got it" }}
      options={{
        // The tooltip should appear immediately, not as a pulse beacon.
        skipBeacon: true,
        buttons: ["primary"],
        // Dismissal is an intentional act (the Got it button), not an
        // errant background click.
        overlayClickAction: false,
        // Project teal, matches the rest of the palette closely enough.
        primaryColor: "#4a7c7a",
        zIndex: 10000,
      }}
    />
  );
}
